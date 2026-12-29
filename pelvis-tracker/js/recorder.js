// Muestras numéricas en memoria (sin video). Exporta CSV.
const MAX = 20000; // ~11 min a 30 fps
const POINTS = ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'];
const HEADER = ['t_ms', 'valid', 'hip_raw', 'hip_filtered', 'velocity', 'trunk_deg', 'knee_deg', 'elbow_deg', 'anchor_drift', 'confidence', 'cycles', 'side', 'anchor',
  ...POINTS.flatMap(p => [p + '_x', p + '_y', p + '_vis'])];

export function createRecorder() {
  const rows = [];
  return {
    add(f) {
      const n = v => (v === undefined || v === null ? '' : +v.toFixed(4));
      rows.push([n(f.t), f.valid ? 1 : 0, n(f.raw), n(f.filtered), n(f.velocity), n(f.angles?.trunk), n(f.angles?.knee), n(f.angles?.elbow),
        n(f.anchorDrift), n(f.confidence), f.stats.count, f.side ?? '', f.anchor ?? '',
        ...POINTS.flatMap(p => [n(f.points?.[p].x), n(f.points?.[p].y), n(f.visibility?.[p])])]);
      if (rows.length > MAX) rows.shift();
    },
    clear() { rows.length = 0; },
    toCSV() { return [HEADER, ...rows].map(r => r.join(',')).join('\n'); },
    get length() { return rows.length; },
  };
}
