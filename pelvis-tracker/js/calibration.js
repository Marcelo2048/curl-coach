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
    const motionOf = (list, name) => Math.hypot(std(list.map(f => f.points[name].x)), std(list.map(f => f.points[name].y))) / torso;
    const hipMotion = motionOf(move, 'hip');
    let anchor = null, best = Infinity;
    for (const name of ANCHORS) {
      const seen = move.filter(f => f.visibility[name] >= 0.6);
      if (seen.length < 0.8 * move.length) continue;
      const motion = motionOf(seen, name);
      if (motion > cfg.staticRatio * hipMotion) continue; // se mueve contigo: no sirve de apoyo
      if (motion < best - 0.003) { best = motion; anchor = name; }
    }
    // Sin un punto quieto a la vista, la referencia es un punto fijo de la imagen (cámara inmóvil).
    const fixed = { x: median(still.map(f => f.points.hip.x)), y: median(still.map(f => f.points.hip.y)) };
    anchor ??= 'camera';
    const ref = f => anchor === 'camera' ? fixed : f.points[anchor];

    // La señal sigue la dirección en que de verdad se mueve la cadera (horizontal, diagonal o vertical).
    const rel = f => ({ x: f.points.hip.x - ref(f).x, y: f.points.hip.y - ref(f).y });
    const axis = principalAxis(move.map(rel));
    const signal = f => (rel(f).x * axis.x + rel(f).y * axis.y) / torso;
    // Ruido = temblor entre cuadros seguidos, así un movimiento suelto no lo infla.
    const s0 = still.map(signal);
    const noise = median(s0.slice(1).map((v, i) => Math.abs(v - s0[i]))) / 0.954;
    const values = move.map(signal);
    const range = percentile(values, 0.95) - percentile(values, 0.05);
    if (range < Math.max(cfg.floorAmplitude, cfg.noiseFactor * noise)) {
      const pct = v => (v * 100).toFixed(1) + ' %';
      return { ok: false, reason: `No vi un recorrido claro: medí ${pct(range)} y necesito ${pct(Math.max(cfg.floorAmplitude, cfg.noiseFactor * noise))}.` };
    }
    const minAmplitude = Math.max(cfg.amplitudeFraction * range, cfg.noiseFactor * noise, cfg.floorAmplitude);

    const posture = {};
    for (const key of Object.keys(cfg.postureTolerance)) {
      const target = median(still.map(f => f.angles[key]));
      const spread = percentile(move.map(f => Math.abs(f.angles[key] - target)), 0.95);
      posture[key] = { target, tolerance: Math.max(cfg.postureTolerance[key], spread + 6) };
    }

    const anchorPos = {
      x: median(move.map(f => ref(f).x)),
      y: median(move.map(f => ref(f).y)),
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
