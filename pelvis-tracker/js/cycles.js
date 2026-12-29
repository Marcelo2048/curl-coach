// Contador de ciclos: atrás -> adelante -> atrás, con histéresis. Sin DOM.
import { CFG } from './config.js';
import { median, mean, std } from './geometry.js';

export function createCycleCounter(minAmplitude = CFG.defaultAmplitude, cfg = CFG) {
  let state, lo, tLo, hi, tStart, rise, closing;
  const cycles = [];
  let partial = 0;

  /** Descarta el ciclo en curso (pérdida de detección, apoyo movido...). */
  function lose() { state = 'back'; lo = null; hi = null; rise = null; closing = null; }
  lose();

  function update(x, t) {
    if (lo === null) { lo = x; tLo = t; return null; }

    if (state === 'back') {
      // El ciclo se cuenta al 70 % del regreso; su duración se completa al llegar atrás.
      if (closing && x < lo - 0.02 * minAmplitude && t - closing.t < 1000) closing.cycle.durationMs = t - closing.start;
      if (x < lo) { lo = x; tLo = t; }
      else if (x <= lo + 0.15 * minAmplitude) tLo = t; // todavía en reposo atrás
      if (t - tLo > cfg.maxCycleMs) { lo = x; tLo = t; rise = null; }

      if (x - lo >= minAmplitude) { state = 'front'; hi = x; tStart = tLo; rise = null; closing = null; return 'forward'; }

      // Intento parcial: subió algo y regresó sin llegar al mínimo.
      if (x - lo >= 0.5 * minAmplitude) rise = Math.max(rise ?? x, x);
      if (rise !== null && rise - x >= 0.4 * minAmplitude) { partial++; rise = null; return 'partial'; }
      return null;
    }

    hi = Math.max(hi, x);
    if (t - tStart > cfg.maxCycleMs) { partial++; lose(); return 'partial'; }
    const needed = Math.max(minAmplitude, cfg.returnFraction * (hi - lo));
    if (hi - x < needed) return null;

    const amplitude = hi - lo;
    const durationMs = t - tStart;
    state = 'back'; lo = x; tLo = t; hi = null;
    if (durationMs < cfg.minCycleMs) return null; // demasiado rápido: ruido
    cycles.push({ t, durationMs, amplitude });
    closing = { t, start: tStart, cycle: cycles[cycles.length - 1] };
    return 'cycle';
  }

  function stats(now) {
    const n = cycles.length;
    const intervals = [];
    for (let i = 1; i < n; i++) {
      const d = cycles[i].t - cycles[i - 1].t;
      if (d < cfg.idleMs) intervals.push(d); // los descansos no cuentan para el ritmo
    }
    const recent = intervals.slice(-5);
    const period = recent.length ? median(recent) : null;
    const idle = n && now - cycles[n - 1].t > Math.max(cfg.idleMs, 2.5 * (period ?? 0));
    const last = cycles.slice(-8);
    let regularity = null;
    if (last.length >= 4 && intervals.length >= 3) {
      const cv = v => std(v) / (mean(v) || 1);
      const c = (cv(intervals.slice(-7)) + cv(last.map(k => k.amplitude))) / 2;
      regularity = Math.round(100 * Math.max(0, 1 - c));
    }
    return {
      count: n,
      partial,
      cadence: period && !idle ? 60000 / period : null,
      averageCadence: intervals.length ? 60000 / mean(intervals) : null,
      lastAmplitude: n ? cycles[n - 1].amplitude : null,
      meanAmplitude: n ? mean(cycles.map(k => k.amplitude)) : null,
      lastDurationMs: n ? cycles[n - 1].durationMs : null,
      meanDurationMs: n ? mean(cycles.map(k => k.durationMs)) : null,
      regularity,
    };
  }

  return {
    update, lose, stats,
    get phase() { return state; },
    get minAmplitude() { return minAmplitude; },
  };
}
