import { openCamera, createDetector } from './pose.js';
import { createSession } from './session.js';
import { createCharts } from './charts.js';
import { createRecorder } from './recorder.js';
import { SIDES } from './config.js';

const $ = id => document.getElementById(id);
const video = $('video'), canvas = $('canvas'), ctx = canvas.getContext('2d');
const store = {
  get(k, d) { try { return localStorage.getItem('pt.' + k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('pt.' + k, v); } catch { /* sin almacenamiento */ } },
};

$('side').value = store.get('side', 'right');
$('model').value = store.get('model', 'full');
$('torsoCm').value = store.get('torsoCm', '');
const session = createSession({ side: $('side').value });
const charts = createCharts($('charts'));
const recorder = createRecorder();
let detector, drawing, facing = store.get('facing', 'user'), lastVideoTime = -1, t0 = null;
let lastPhase = null, paused = false, voice = false, flashUntil = 0, flashText = '', frameTimes = [], validWindow = [];

const PARTS = { trunk: 'el tronco', knee: 'las rodillas', elbow: 'los codos' };
const ANCHOR_NAMES = { ankle: 'tobillo', knee: 'rodilla', elbow: 'codo', wrist: 'muñeca', shoulder: 'hombro', camera: 'punto fijo de la imagen' };

function banner(text, kind) {
  $('banner').textContent = text;
  $('banner').className = kind;
}
function say(text) {
  if (!voice || !window.speechSynthesis) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text); u.lang = 'es-US';
  speechSynthesis.speak(u);
}
const num = (v, d = 0) => (v === null || v === undefined ? '—' : v.toFixed(d));
function distance(v) {
  if (v === null || v === undefined) return '—';
  const cm = parseFloat($('torsoCm').value);
  return cm > 0 ? (v * cm).toFixed(1) + ' cm' : (v * 100).toFixed(0) + ' %';
}

function postureLabel(f) {
  const lean = Math.abs(f.angles.trunk);
  const trunk = lean < 30 ? 'erguido' : lean < 60 ? 'inclinado' : 'horizontal';
  const knees = !f.usable.knee ? '' : f.angles.knee > 150 ? ', piernas extendidas' : ', rodillas flexionadas';
  return `Tronco ${trunk}${knees}`;
}

function update(f) {
  const s = f.stats;
  $('count').textContent = s.count;
  $('partial').textContent = s.partial + ' parciales';
  $('cadence').textContent = num(s.cadence);
  $('avgCadence').textContent = num(s.averageCadence);
  $('amplitude').textContent = distance(s.lastAmplitude);
  $('meanAmplitude').textContent = distance(s.meanAmplitude);
  $('duration').textContent = s.lastDurationMs === null ? '—' : (s.lastDurationMs / 1000).toFixed(2) + ' s';
  $('meanDuration').textContent = s.meanDurationMs === null ? '—' : (s.meanDurationMs / 1000).toFixed(2) + ' s';
  $('speed').textContent = s.lastDurationMs ? distance(2 * s.lastAmplitude / (s.lastDurationMs / 1000)) + '/s' : '—';
  $('regularity').textContent = s.regularity === null ? '—' : s.regularity + ' %';
  $('hold').textContent = (f.holdMs / 1000).toFixed(0) + ' s';
  $('calibrated').textContent = f.calibrated ? 'Calibrado · apoyo: ' + ANCHOR_NAMES[f.anchor] : 'Sin calibrar';
  $('displacement').textContent = f.valid ? distance(f.filtered) : '—';
  $('velocity').textContent = f.valid ? distance(f.velocity) + '/s' : '—';
  $('trunk').textContent = f.valid ? f.angles.trunk.toFixed(0) + '°' : '—';
  $('posture').textContent = f.valid ? postureLabel(f) : '—';
  $('motion').textContent = !f.valid || Math.abs(f.velocity) < 0.08 ? 'quieto' : f.velocity > 0 ? 'avanza →' : '← retrocede';

  if (f.event === 'calibrated') { flashText = 'Calibrado. ¡Dale!'; flashUntil = f.t + 2500; say('Calibrado'); }
  if (f.event === 'calibration-failed') { flashText = f.message; flashUntil = f.t + 6000; say('No pude calibrar'); }
  if (f.event === 'cycle') say(String(s.count));
  if (f.event === 'partial') { flashText = 'Recorrido corto'; flashUntil = f.t + 1500; }

  const phase = f.calibration?.phase ?? null;
  if (phase !== lastPhase) {
    if (phase === 'still') say('Quieto');
    if (phase === 'move') say('Muévete');
    lastPhase = phase;
  }

  if (f.calibration) {
    const secs = Math.ceil(f.calibration.remainingMs / 1000);
    const step = f.calibration.phase === 'still' ? `Quieto en tu postura objetivo: ${secs}` : `Ahora muévete como vas a hacerlo: ${secs}`;
    if (phase === 'ready') banner(`Acomódate en tu posición: ${secs}`, 'warn');
    else banner(f.valid ? step : f.reason + ' (calibración en pausa)', 'warn');
  } else if (!f.valid) banner(f.reason, 'idle');
  else if (f.t < flashUntil) banner(flashText, flashText.startsWith('Calibrado') ? 'good' : 'bad');
  else if (f.warnings.length) banner(f.warnings[0], 'bad');
  else if (f.inPosture === false) banner('Fuera de postura: revisa ' + f.offPosture.map(k => PARTS[k]).join(' y '), 'bad');
  else if (f.inPosture) banner('Bien: en postura', 'good');
  else banner('Contando sin calibrar. Toca "Calibrar" para más precisión.', 'idle');
}

function draw(f, landmarks) {
  const w = canvas.width, h = canvas.height;
  ctx.save();
  if (facing === 'user') { ctx.translate(w, 0); ctx.scale(-1, 1); } // espejo solo en la vista
  ctx.drawImage(video, 0, 0, w, h);
  if (landmarks) {
    const color = f.valid && f.inPosture !== false ? '#22c55e' : '#f59e0b';
    drawing.drawConnectors(landmarks, detector.PoseLandmarker.POSE_CONNECTIONS, { color: '#ffffff55', lineWidth: 2 });
    if (f.side) {
      const ids = SIDES[f.side];
      const chain = [['wrist', 'elbow'], ['elbow', 'shoulder'], ['shoulder', 'hip'], ['hip', 'knee'], ['knee', 'ankle']]
        .map(([a, b]) => ({ start: ids[a], end: ids[b] }));
      drawing.drawConnectors(landmarks, chain, { color, lineWidth: 5 });
      drawing.drawLandmarks(['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle'].map(k => landmarks[ids[k]]), { color, fillColor: '#fff', radius: 5 });
      if (f.valid) {
        const hip = landmarks[ids.hip], a = landmarks[ids[f.anchor]];
        // Línea amarilla = dirección en la que se está midiendo la cadera.
        const half = 0.35 * f.torso;
        ctx.beginPath();
        ctx.moveTo(f.points.hip.x - f.axis.x * half, f.points.hip.y - f.axis.y * half);
        ctx.lineTo(f.points.hip.x + f.axis.x * half, f.points.hip.y + f.axis.y * half);
        ctx.strokeStyle = '#fde047'; ctx.lineWidth = 4; ctx.stroke();
        drawing.drawLandmarks([hip], { color: '#ef4444', fillColor: '#ef4444', radius: 9 });
        if (a) drawing.drawLandmarks([a], { color: '#38bdf8', fillColor: '#38bdf8', radius: 9 });
      }
    }
  }
  ctx.restore();
}

function loop() {
  requestAnimationFrame(loop);
  if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  const w = video.videoWidth, h = video.videoHeight;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const t = performance.now();
  const landmarks = detector.landmarker.detectForVideo(video, t).landmarks[0] ?? null;
  const f = session.process(landmarks, w, h, t);
  draw(f, landmarks);
  update(f);
  recorder.add(f);

  t0 ??= t;
  frameTimes.push(t); while (t - frameTimes[0] > 2000) frameTimes.shift();
  validWindow.push(f.valid); if (validWindow.length > 150) validWindow.shift();
  $('fps').textContent = (frameTimes.length / 2).toFixed(0);
  $('validPct').textContent = Math.round(100 * validWindow.filter(Boolean).length / validWindow.length) + ' %';

  if (!paused) {
    const v = f.valid;
    charts.push((t - t0) / 1000, [
      [v ? f.raw * 100 : null, v ? f.filtered * 100 : null],
      [v ? f.angles.trunk : null],
      [v && f.calibrated ? f.anchorDrift * 100 : null],
      [v ? f.confidence : null],
    ]);
  }
}

async function start() {
  $('start').disabled = true;
  try {
    banner('Pidiendo la cámara…', 'idle');
    await openCamera(video, facing);
    banner('Cargando MediaPipe (la primera vez tarda)…', 'idle');
    detector ??= await createDetector($('model').value);
    drawing = new detector.DrawingUtils(ctx);
    $('start').hidden = true;
    document.body.classList.add('running');
    ['calibrate', 'reset', 'camera', 'flip', 'pause', 'export'].forEach(id => { $(id).disabled = false; });
    navigator.wakeLock?.request('screen').catch(() => {});
    loop();
  } catch (e) {
    const msg = e.name === 'NotAllowedError' ? 'Permiso de cámara denegado. Actívalo en los ajustes del sitio.' : 'Error: ' + e.message;
    banner(msg, 'bad');
    $('start').disabled = false;
  }
}

$('start').onclick = start;
$('calibrate').onclick = () => { flashUntil = 0; session.startCalibration(); say('Acomódate'); };
$('reset').onclick = () => { session.cancelCalibration(); recorder.clear(); charts.clear(); };
$('flip').onclick = () => session.flip();
$('camera').onclick = async () => {
  facing = facing === 'user' ? 'environment' : 'user';
  store.set('facing', facing);
  try { await openCamera(video, facing); session.setSide($('side').value); }
  catch (e) { banner('No pude cambiar de cámara: ' + e.message, 'bad'); }
};
$('pause').onclick = () => { paused = !paused; $('pause').textContent = paused ? 'Seguir gráficas' : 'Pausar gráficas'; if (paused) charts.redraw(); };
$('export').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([recorder.toCSV()], { type: 'text/csv' }));
  a.download = 'sesion.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('voice').onclick = () => { voice = !voice; $('voice').textContent = 'Voz: ' + (voice ? 'sí' : 'no'); say('Voz activada'); };
$('side').onchange = () => { store.set('side', $('side').value); session.setSide($('side').value); };
$('model').onchange = () => { store.set('model', $('model').value); location.reload(); };
$('torsoCm').onchange = () => store.set('torsoCm', $('torsoCm').value);
$('gate').onchange = () => session.setRequirePosture($('gate').checked);
