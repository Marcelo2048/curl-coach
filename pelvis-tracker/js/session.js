// Une landmarks -> señales -> ciclos -> postura. Sin DOM, para poder probarlo en Node.
import { CFG, SIDES, ANCHORS } from './config.js';
import { dist, jointAngle, trunkAngle, median } from './geometry.js';
import { createCycleCounter } from './cycles.js';
import { createCalibration } from './calibration.js';
import { OneEuroFilter } from '../vendor/one-euro.js';

export function createSession({ side = 'right', cfg = CFG } = {}) {
  let counter = createCycleCounter(cfg.defaultAmplitude, cfg);
  let calibration = null, profile = null, direction = null, flipped = false;
  let now = 0, readyAt = null;
  let activeSide = side === 'auto' ? null : side;
  let requirePosture = false;
  const filter = new OneEuroFilter(30, cfg.filter.minCutoff, cfg.filter.beta);
  let anchor, anchorSmooth, torsos, lastT, lastValidT, lastRaw, jumps, prevFiltered, velocity, holdMs, message;

  function resetSignal() {
    filter.reset();
    anchorSmooth = null; lastRaw = null; jumps = 0; prevFiltered = null; velocity = 0;
  }
  function reset() {
    counter = createCycleCounter(profile?.minAmplitude ?? cfg.defaultAmplitude, cfg);
    anchor = profile?.anchor ?? null;
    torsos = []; lastT = null; lastValidT = null; holdMs = 0; message = null;
    resetSignal();
  }
  reset();

  function startCalibration() {
    calibration = createCalibration(cfg);
    readyAt = null;
    profile = null; direction = null;
    activeSide = side === 'auto' ? null : side;
    reset();
  }
  function cancelCalibration() { calibration = null; reset(); }

  function pickSide(lm) {
    const score = s => ['shoulder', 'hip', 'knee'].reduce((a, k) => a + (lm[SIDES[s][k]].visibility ?? 0), 0);
    return score('right') >= score('left') ? 'right' : 'left';
  }

  function invalid(t, reason) {
    calibration?.pause();
    if (lastValidT !== null && t - lastValidT > cfg.maxGapMs) {
      counter.lose(); resetSignal(); lastValidT = null;
    }
    lastT = t;
    return { valid: false, t, reason, ...status() };
  }

  function status() {
    return {
      stats: counter.stats(lastT ?? 0),
      holdMs,
      calibration: calibration && (now < readyAt
        ? { phase: 'ready', remainingMs: readyAt - now }
        : { phase: calibration.phase, remainingMs: calibration.remainingMs }),
      calibrated: !!profile,
      side: activeSide,
      anchor,
    };
  }

  /** lm: 33 landmarks normalizados de MediaPipe (o null); w,h: tamaño del video; t: ms. */
  function process(lm, w, h, t) {
    now = t;
    if (calibration && readyAt === null) readyAt = t + cfg.readyMs;
    if (!lm) return invalid(t, 'No te veo. Ponte de perfil, con el cuerpo en cuadro.');
    if (!activeSide) activeSide = pickSide(lm);
    const ids = SIDES[activeSide];
    const points = {}, visibility = {};
    for (const [name, i] of Object.entries(ids)) {
      points[name] = { x: lm[i].x * w, y: lm[i].y * h };
      visibility[name] = lm[i].visibility ?? 0;
    }
    const seen = n => visibility[n] >= cfg.minVisibility;
    if (!seen('hip') || !seen('shoulder')) return invalid(t, 'No veo bien el hombro o la cadera.');

    const torsoPx = dist(points.shoulder, points.hip);
    if (torsoPx < 0.08 * Math.max(w, h)) return invalid(t, 'Acércate un poco a la cámara.');
    torsos.push(torsoPx);
    if (torsos.length > 90) torsos.shift();
    const torso = profile?.torso ?? median(torsos);

    if (!anchor || (!profile && !seen(anchor))) {
      const next = ANCHORS.find(seen);
      if (next !== anchor) { anchor = next; counter.lose(); resetSignal(); }
    }
    const fixedRef = anchor === 'camera';
    if (!anchor || (!fixedRef && !seen(anchor))) return invalid(t, 'No veo el punto de apoyo (' + (anchor ?? 'ninguno') + ').');

    // "Adelante" = hacia donde mira la persona (nariz respecto a la oreja; si no, punta del pie).
    if (direction === null) {
      const nose = { x: lm[0].x * w, v: lm[0].visibility ?? 0 };
      if (nose.v >= 0.5 && seen('ear') && Math.abs(nose.x - points.ear.x) > 0.04 * torso) direction = Math.sign(nose.x - points.ear.x);
      else if (seen('toe') && seen('heel') && Math.abs(points.toe.x - points.heel.x) > 0.04 * torso) direction = Math.sign(points.toe.x - points.heel.x);
    }
    const sign = (direction ?? 1) * (flipped ? -1 : 1);

    const dt = lastValidT === null ? 0 : (t - lastValidT) / 1000;
    const a = fixedRef ? profile.anchorPos : points[anchor]; // la versión suavizada solo sirve para detectar que se movió
    if (!anchorSmooth || dt > cfg.maxGapMs / 1000) anchorSmooth = { ...a };
    else {
      const k = dt / (cfg.anchorSmoothing + dt);
      anchorSmooth.x += k * (a.x - anchorSmooth.x);
      anchorSmooth.y += k * (a.y - anchorSmooth.y);
    }

    // Se resta el apoyo del mismo cuadro: así una traslación del cuerpo se cancela sin retraso.
    const axis = profile
      ? { x: profile.axis.x * (flipped ? -1 : 1), y: profile.axis.y * (flipped ? -1 : 1) }
      : { x: sign, y: 0 };
    const raw = ((points.hip.x - a.x) * axis.x + (points.hip.y - a.y) * axis.y) / torso;
    if (lastRaw !== null && Math.abs(raw - lastRaw) > cfg.maxJump && ++jumps < 3) return invalid(t, 'Salto en la detección.');
    if (jumps >= 3) { filter.reset(); counter.lose(); prevFiltered = null; }
    jumps = 0; lastRaw = raw;

    const filtered = filter.filter(raw, t / 1000);
    if (prevFiltered !== null && dt > 0) velocity += 0.4 * ((filtered - prevFiltered) / dt - velocity);
    prevFiltered = filtered;

    const angles = {
      trunk: (direction ?? 1) * trunkAngle(points.shoulder, points.hip), // + = hacia adelante
      knee: jointAngle(points.hip, points.knee, points.ankle),
      elbow: jointAngle(points.shoulder, points.elbow, points.wrist),
    };
    const usable = { knee: seen('knee') && seen('ankle'), elbow: seen('elbow') && seen('wrist'), trunk: true };

    let inPosture = null, offPosture = [];
    let anchorDrift = 0;
    const warnings = [];
    if (profile) {
      for (const [key, rule] of Object.entries(profile.posture)) {
        if (usable[key] && Math.abs(angles[key] - rule.target) > rule.tolerance) offPosture.push(key);
      }
      inPosture = offPosture.length === 0;
      if (inPosture && dt < 0.25) holdMs += dt * 1000;
      anchorDrift = dist(anchorSmooth, profile.anchorPos) / torso;
      if (anchorDrift > cfg.anchorMoved) warnings.push('El apoyo se movió: recalibra');
      if (Math.abs(median(torsos) / profile.torso - 1) > cfg.scaleChange) warnings.push('Cambió la distancia o el ángulo: recalibra');
    }

    let event = null;
    if (calibration && t < readyAt) {
      // cuenta regresiva: todavía no se mide nada
    } else if (calibration) {
      const result = calibration.add({ points, visibility, torsoPx, angles }, t);
      if (result) {
        calibration = null;
        if (result.ok) {
          // Positivo = hacia donde miras; si el movimiento es más vertical, positivo = hacia abajo.
          const u = result.axis;
          if (Math.abs(u.x) >= Math.abs(u.y) ? u.x * (direction ?? 1) < 0 : u.y < 0) { u.x = -u.x; u.y = -u.y; }
          profile = result; reset(); message = null; event = 'calibrated'; }
        else { message = result.reason; event = 'calibration-failed'; }
      }
    } else if (warnings.length || (requirePosture && inPosture === false)) {
      counter.lose();
    } else {
      event = counter.update(filtered, t);
    }

    lastT = t; lastValidT = t;
    return {
      valid: true, t, event, message, points, visibility,
      axis, raw, filtered, velocity, angles, usable, inPosture, offPosture,
      anchorDrift, warnings, torso, direction: sign,
      confidence: Math.min(visibility.hip, visibility.shoulder, anchor === 'camera' ? 1 : visibility[anchor] ?? 0),
      phase: counter.phase, minAmplitude: counter.minAmplitude,
      ...status(),
    };
  }

  return {
    process, reset, startCalibration, cancelCalibration,
    flip() { flipped = !flipped; counter.lose(); resetSignal(); },
    setSide(s) { side = s; activeSide = s === 'auto' ? null : s; profile = null; direction = null; calibration = null; reset(); },
    setRequirePosture(v) { requirePosture = v; counter.lose(); },
  };
}
