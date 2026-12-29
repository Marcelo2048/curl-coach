// Calibración en dos fases: quieto en la postura objetivo, luego moviéndose. Sin DOM.
import { CFG, ANCHORS } from './config.js';
import { percentile, median, std, principalAxis } from './geometry.js';

export function createCalibration(cfg = CFG) {
  const still = [], move = [];
  let phase = 'still', elapsed = 0, lastT = null;

  /** frame: { points, visibility, torsoPx, angles } */
  function add(frame, t) {
    if (lastT !== null) elapsed += Math.min(t - lastT, 100); // solo avanza con pose válida
    lastT = t;
    (phase === 'still' ? still : move).push(frame);
    const goal = phase === 'still' ? cfg.stillMs : cfg.moveMs;
    if (elapsed < goal) return null;
    if (phase === 'still') { phase = 'move'; elapsed = 0; return null; }
    return finish();
  }

  function finish() {
    const torso = median(still.map(f => f.torsoPx));

    // Apoyo = el punto visible que menos se movió mientras te movías.
    let anchor = null, best = Infinity;
    for (const name of ANCHORS) {
      const seen = move.filter(f => f.visibility[name] >= 0.6);
      if (seen.length < 0.8 * move.length) continue;
      const motion = Math.hypot(std(seen.map(f => f.points[name].x)), std(seen.map(f => f.points[name].y))) / torso;
      if (motion < best - 0.003) { best = motion; anchor = name; }
    }
    if (!anchor) return { ok: false, reason: 'No encontré un punto de apoyo visible (tobillo, rodilla, codo…).' };

    // La señal sigue la dirección en que de verdad se mueve la cadera (horizontal, diagonal o vertical).
    const rel = f => ({ x: f.points.hip.x - f.points[anchor].x, y: f.points.hip.y - f.points[anchor].y });
    const axis = principalAxis(move.map(rel));
    const signal = f => (rel(f).x * axis.x + rel(f).y * axis.y) / torso;
    const noise = std(still.map(signal));
    const values = move.map(signal);
    const range = percentile(values, 0.95) - percentile(values, 0.05);
    if (range < Math.max(cfg.floorAmplitude, cfg.noiseFactor * noise)) {
      return { ok: false, reason: 'No vi un recorrido claro de la cadera. Muévete durante la segunda fase.' };
    }
    const minAmplitude = Math.max(cfg.amplitudeFraction * range, cfg.noiseFactor * noise, cfg.floorAmplitude);

    const posture = {};
    for (const key of Object.keys(cfg.postureTolerance)) {
      const target = median(still.map(f => f.angles[key]));
      const spread = percentile(move.map(f => Math.abs(f.angles[key] - target)), 0.95);
      posture[key] = { target, tolerance: Math.max(cfg.postureTolerance[key], spread + 6) };
    }

    const anchorPos = {
      x: median(move.map(f => f.points[anchor].x)),
      y: median(move.map(f => f.points[anchor].y)),
    };
    return { ok: true, axis, anchor, torso, noise, range, minAmplitude, posture, anchorPos };
  }

  return {
    add,
    pause() { lastT = null; },
    get phase() { return phase; },
    get remainingMs() { return Math.max(0, (phase === 'still' ? cfg.stillMs : cfg.moveMs) - elapsed); },
  };
}
