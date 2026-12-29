import uPlot from '../vendor/uPlot.esm.js';
import { CFG } from './config.js';

const DEFS = [
  { title: 'Cadera en su eje de movimiento (% tronco)', series: [['cruda', '#64748b'], ['filtrada', '#22c55e']] },
  { title: 'Inclinación del tronco (°)', series: [['tronco', '#f59e0b']] },
  { title: 'Desplazamiento del apoyo (% tronco)', series: [['apoyo', '#f472b6']] },
  { title: 'Confianza', series: [['mínima', '#38bdf8']] },
];

export function createCharts(container) {
  const data = DEFS.map(d => [[], ...d.series.map(() => [])]);
  const sync = uPlot.sync('tracker');
  const size = () => ({ width: Math.max(280, container.clientWidth), height: 130 });
  const plots = DEFS.map((d, i) => new uPlot({
    ...size(), title: d.title,
    cursor: { sync: { key: sync.key } },
    scales: { x: { time: false } },
    axes: [{ stroke: '#94a3b8', grid: { stroke: '#1e293b' } }, { stroke: '#94a3b8', grid: { stroke: '#1e293b' }, size: 44 }],
    series: [{ label: 's' }, ...d.series.map(([label, stroke]) => ({ label, stroke, width: 2, spanGaps: false, points: { show: false } }))],
  }, data[i], container));

  new ResizeObserver(() => plots.forEach(p => p.setSize(size()))).observe(container);
  let lastDraw = 0;

  return {
    push(t, rows) {
      data.forEach((d, i) => {
        d[0].push(t);
        rows[i].forEach((v, j) => d[j + 1].push(v));
        while (d[0].length && t - d[0][0] > CFG.chartSeconds) d.forEach(a => a.shift());
      });
      if (t - lastDraw > 0.1) { lastDraw = t; plots.forEach((p, i) => p.setData(data[i])); }
    },
    redraw() { plots.forEach((p, i) => p.setData(data[i])); },
    clear() { data.forEach(d => d.forEach(a => { a.length = 0; })); this.redraw(); },
  };
}
