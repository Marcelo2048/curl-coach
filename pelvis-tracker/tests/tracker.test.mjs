// Pruebas con datos sintéticos (no usan cámara ni MediaPipe). Correr: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCycleCounter } from '../js/cycles.js';
import { createSession } from '../js/session.js';

let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5;

function feed(counter, fn, seconds, t0 = 0, fps = 30) {
  for (let i = 0; i < seconds * fps; i++) counter.update(fn(i / fps), t0 + i * 1000 / fps);
  return t0 + seconds * 1000;
}
const wave = (hz, amp) => s => amp * (1 - Math.cos(2 * Math.PI * hz * s)) / 2;

test('10 ciclos = 10, incluido el último aunque se detenga atrás', () => {
  const c = createCycleCounter(0.1);
  const t = feed(c, wave(1, 0.3), 10);
  feed(c, () => 0, 1, t);
  assert.equal(c.stats(t).count, 10);
  assert.ok(Math.abs(c.stats(t).cadence - 60) < 2);
});

test('ruido y temblor pequeño no cuentan', () => {
  const c = createCycleCounter(0.1);
  feed(c, () => rnd() * 0.05, 20);
  assert.equal(c.stats(20000).count, 0);
});

test('rebote cerca del extremo no duplica', () => {
  const c = createCycleCounter(0.1);
  const path = [0, .15, .3, .24, .3, .2, .27, .1, 0, .02, 0];
  path.forEach((x, i) => c.update(x, i * 300));
  assert.equal(c.stats(3300).count, 1);
});

test('medio recorrido es parcial, no ciclo', () => {
  const c = createCycleCounter(0.1);
  feed(c, wave(1, 0.07), 5);
  assert.equal(c.stats(5000).count, 0);
  assert.equal(c.stats(5000).partial, 5);
});

test('ir y no regresar no cuenta; lose() descarta el ciclo en curso', () => {
  const c = createCycleCounter(0.1);
  [0, .1, .2, .3, .3].forEach((x, i) => c.update(x, i * 300));
  c.lose();
  c.update(0, 1800);
  assert.equal(c.stats(1800).count, 0);
});

// Esqueleto de perfil mirando a la derecha; la cadera oscila en x.
function skeleton(dx, noise = 0, hidden = false) {
  const lm = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 0.1 }));
  const set = (i, x, y) => { lm[i] = { x: x + rnd() * noise, y: y + rnd() * noise, visibility: hidden ? 0.1 : 0.95 }; };
  set(0, .62, .22); set(8, .58, .22);
  set(12, .52, .30); set(14, .54, .42); set(16, .57, .52);
  set(24, .50 + dx, .55); set(26, .53, .73); set(28, .52, .92);
  set(30, .50, .94); set(32, .57, .94);
  return lm;
}
const W = 1280, H = 720;
function run(s, fn, seconds, t0, opts = {}) {
  let last;
  for (let i = 0; i < seconds * 30; i++) {
    const t = t0 + i * 1000 / 30;
    last = s.process(skeleton(fn(i / 30), opts.noise ?? 0.002, opts.hidden), W, H, t);
    opts.each?.(last);
  }
  return { t: t0 + seconds * 1000, last };
}

test('calibra y cuenta 8 ciclos con ruido', () => {
  const s = createSession();
  run(s, () => 0, 0.2, 0);
  s.startCalibration();
  let calibrated = false;
  const each = f => { if (f.event === 'calibrated') calibrated = true; };
  let r = run(s, () => 0, 8.2, 200, { each });
  r = run(s, wave(1, 0.06), 10.5, r.t, { each });
  assert.ok(calibrated, 'no calibró');
  r = run(s, () => 0, 1, r.t);
  s.reset();
  r = run(s, () => 0, 1, r.t);
  r = run(s, wave(1, 0.06), 8, r.t);
  r = run(s, () => 0, 1, r.t);
  assert.equal(r.last.stats.count, 8);
  assert.equal(r.last.direction, 1);
  assert.ok(['ankle', 'knee', 'elbow', 'wrist', 'shoulder'].includes(r.last.anchor));
  assert.equal(r.last.inPosture, true);
});

test('calibración sin movimiento falla con mensaje', () => {
  const s = createSession();
  s.startCalibration();
  const events = [];
  run(s, () => 0, 19, 0, { each: f => f.event && events.push(f.event) });
  assert.deepEqual(events, ['calibration-failed']);
});

test('pérdida breve de detección se tolera; larga descarta el ciclo', () => {
  const s = createSession();
  let r = run(s, () => 0, 1, 0);
  r = run(s, wave(0.5, 0.09), 0.5, r.t);
  r = run(s, () => 0, 2, r.t, { hidden: true });
  assert.equal(r.last.valid, false);
  r = run(s, () => 0, 2, r.t);
  assert.equal(r.last.stats.count, 0);
  r = run(s, wave(1, 0.09), 1, r.t);
  s.process(null, W, H, r.t);
  r = run(s, () => 0, 1, r.t + 33);
  assert.equal(r.last.stats.count, 1);
});

test('trasladar todo el cuerpo no cuenta ciclos', () => {
  const s = createSession();
  let last;
  for (let i = 0; i < 300; i++) {
    const shift = 0.05 * Math.sin(i / 30 * 2 * Math.PI * 0.3);
    last = s.process(skeleton(0).map(p => ({ ...p, x: p.x + shift })), W, H, i * 33);
  }
  assert.equal(last.stats.count, 0);
});

test('duración y amplitud medidas cerca de las reales (ciclo de 1 s, 0.3)', () => {
  const c = createCycleCounter(0.1);
  feed(c, wave(1, 0.3), 6);
  const s = c.stats(6000);
  assert.ok(s.meanDurationMs > 850 && s.meanDurationMs <= 1050, String(s.meanDurationMs));
  assert.ok(Math.abs(s.meanAmplitude - 0.3) < 0.02);
});

// Misma prueba con la cadera moviéndose en diagonal y en vertical.
for (const [name, kx, ky] of [['diagonal', 0.7, 0.7], ['vertical', 0, 1]]) {
  test(`movimiento ${name}: calibra el eje y cuenta 8`, () => {
    const s = createSession();
    let t = 0, last;
    const go = (fn, sec) => {
      for (let i = 0; i < sec * 30; i++) {
        const lm = skeleton(0, 0.002), d = fn(i / 30);
        lm[24].x += d * kx; lm[24].y += d * ky * W / H;
        last = s.process(lm, W, H, t); t += 1000 / 30;
      }
    };
    go(() => 0, 0.2); s.startCalibration(); go(() => 0, 8.2); go(wave(1, 0.06), 10.5);
    go(() => 0, 1); s.reset(); go(() => 0, 1); go(wave(1, 0.06), 8); go(() => 0, 1);
    assert.equal(last.stats.count, 8);
    assert.ok(Math.abs(last.stats.meanAmplitude - 0.42) < 0.06, String(last.stats.meanAmplitude));
  });
}

test('sin rodillas ni tobillos y con el cuerpo meciéndose, usa la imagen y cuenta', () => {
  const s = createSession();
  let t = 0, last;
  const go = (fn, sec) => {
    for (let i = 0; i < sec * 30; i++) {
      const lm = skeleton(0, 0.002), d = fn(i / 30);
      for (const p of [0, 8, 12, 14, 16, 24]) lm[p].x += d; // todo el tronco se mueve junto
      for (const k of [26, 28, 30, 32]) lm[k].visibility = 0.1;
      last = s.process(lm, W, H, t); t += 1000 / 30;
    }
  };
  go(() => 0, 0.2); s.startCalibration();
  go(i => 0.2 * Math.max(0, 1 - i / 4), 5); // todavía acomodándose
  go(() => 0, 3.2); go(wave(1, 0.06), 10.5);
  assert.equal(last.calibrated, true);
  assert.equal(last.anchor, 'camera');
  go(() => 0, 1); s.reset(); go(() => 0, 1); go(wave(1, 0.06), 8); go(() => 0, 1);
  assert.equal(last.stats.count, 8);
});
