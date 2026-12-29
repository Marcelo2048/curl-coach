export const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Ángulo en b (grados) entre b->a y b->c. */
export function jointAngle(a, b, c) {
  const ux = a.x - b.x, uy = a.y - b.y, vx = c.x - b.x, vy = c.y - b.y;
  const n = Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / n))) * 180 / Math.PI;
}

/** Inclinación respecto a la vertical: 0 = erguido, ±90 = horizontal. Positivo = hombro hacia +x. */
export function trunkAngle(shoulder, hip) {
  return Math.atan2(shoulder.x - hip.x, hip.y - shoulder.y) * 180 / Math.PI;
}

export function percentile(values, p) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
export const median = v => percentile(v, 0.5);
export const mean = v => v.reduce((a, b) => a + b, 0) / (v.length || 1);
export function std(v) {
  const m = mean(v);
  return Math.sqrt(mean(v.map(x => (x - m) ** 2)));
}
