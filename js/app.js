import { STICKERS, MOVES, SOLVED, COLORS, applyMove, isSolved, solve, parseState, classify, feature } from './cube.js';
import { rot, mul, stickerPoints, projectR, homography, guidePose, projector, fitScan, CORNER7, Sampler, readColors, LAYOUTS, R0, stickerQuad } from './vision.js';
import { log, report, sideRows, sides, VIEW, VERSION } from './debug.js';
import { LiveScan, SolveView, FACE, facing } from './scan.js';
import { findCube, relabel, nearestSym } from './pose.js';
import { drawCube, drawFrame, framePoints, drawSamples, drawHandles, drawTurn } from './draw.js';

const $ = s => document.querySelector(s);
const view = $('#view'), stage = $('#stage'), panel = $('#panel'), video = $('#video'), mini = $('#mini'), status = $('#status'), tools = $('#tools');
const g = view.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULT_REFS = COLORS.map(c => feature(...c.rgb));

let W = 0, H = 0, dpr = 1;
let mode = 'home', shot = 0, shots = [], frozen = null, pts = null, active = -1;
// lab: Farben in Foto-Reihenfolge (0–11 Foto 1, 12–23 Foto 2, je 4 pro Seite); state: derselbe Würfel im festen Modell
let lab = Array(24).fill(-1), state = [...lab], refs = DEFAULT_REFS, sel = -1, side = 0, note = '';
// pics: sechs Einzelbilder aus dem Live-Scan; dann ist lab schon in Modell-Reihenfolge
let scan = null, pics = null, lastFrame = -1;
let total = 0, states = [], moves = [], step = 0, tracker = null, live = false, turnedShown = false, t0 = 0;
let demo = { st: SOLVED, seq: [], i: 0, t: 0 };

// ---- Kamera -----------------------------------------------------------------
let stream = null, wake = null;
async function startCamera() {
  if (stream) return true;
  if (!navigator.mediaDevices?.getUserMedia) return false;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    video.srcObject = stream; await video.play(); return true;
  } catch (e) { stopCamera(); return false; }
}
// ---- Belichtung und Weißabgleich während des Scans einfrieren ----------------
let light = { state: 'offen', note: '' };
const wait = ms => new Promise(ok => setTimeout(ok, ms));
const tiny = document.createElement('canvas'); tiny.width = tiny.height = 24;
function meanRGB() {
  const c = tiny.getContext('2d', { willReadFrequently: true }); c.drawImage(video, 0, 0, 24, 24);
  const d = c.getImageData(0, 0, 24, 24).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i++) if (i % 4 < 3) m[i % 4] += d[i] / 576; return m;
}
// Jede Einstellung einzeln: aktuellen Wert der Automatik festhalten, Bild prüfen, notfalls zurück.
async function freezeLight() {
  const track = stream?.getVideoTracks()[0]; if (!track) return;
  light = { state: 'läuft', note: '' }; const notes = [];
  const cap = track.getCapabilities?.() ?? {};
  for (const [label, mode, keys] of [['Weißabgleich', 'whiteBalanceMode', ['colorTemperature']], ['Belichtung', 'exposureMode', ['exposureTime', 'iso']]]) {
    if (!cap[mode]?.includes('manual')) { notes.push(`${label}: vom Gerät nicht unterstützt`); continue; }
    const now = track.getSettings(), set = { [mode]: 'manual' }; for (const k of keys) if (cap[k] && now[k]) set[k] = now[k];
    const a = meanRGB(); let ok = false;
    try { await track.applyConstraints({ advanced: [set] }); await wait(450); ok = track.getSettings()[mode] === 'manual'; } catch { ok = false; }
    if (stream?.getVideoTracks()[0] !== track) return;
    const b = meanRGB(), sum = v => v[0] + v[1] + v[2] + 6, gain = sum(b) / sum(a), tint = Math.max(...[0, 1, 2].map(i => Math.abs(a[i] / sum(a) - b[i] / sum(b))));
    const fine = ok && gain > .6 && gain < 1.6 && tint < .05;
    if (!fine) { try { await track.applyConstraints({ advanced: [{ [mode]: 'continuous' }] }); } catch { /* bleibt, wie es ist */ } await wait(350); }
    notes.push(`${label}: ${fine ? 'fest' : 'Automatik'} (${keys.map(k => `${k} ${now[k] ?? '?'}`).join(', ')}, Helligkeit x${gain.toFixed(2)}, Farbstich ${tint.toFixed(3)})`);
  }
  light = { state: 'fertig', note: notes.join('; ') };
}
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }
async function keepAwake(on) {
  try { if (on && !wake) wake = await navigator.wakeLock?.request('screen'); else if (!on) { await wake?.release(); wake = null; } } catch { wake = null; }
}
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { wake = null; light.state = 'offen'; if (stream) { stopCamera(); stage.dataset.resume = '1'; } }
  else if (stage.dataset.resume) { delete stage.dataset.resume; if (mode === 'scan' || mode === 'live' || (mode === 'solve' && live)) { if (!await startCamera()) cameraLost(); if (mode === 'solve') keepAwake(true); } }
});
function cameraLost() { if (mode === 'solve') { live = false; render(); } else go('nocam'); }

// Bild füllend in die Bühne legen; liefert Kameramodell. Brennweite: typische Handykamera.
function cover(sw, sh, w = W, h = H) { const k = Math.max(w / sw, h / sh); return { k, x: (w - sw * k) / 2, y: (h - sh * k) / 2, w: sw * k, h: sh * k, f: .78 * Math.max(sw, sh) * k }; }
const work = document.createElement('canvas'), wg = work.getContext('2d', { willReadFrequently: true });
function sampler(src, sw, sh, w, h, k) {
  work.width = Math.round(w * k); work.height = Math.round(h * k);
  const c = cover(sw, sh, w, h);
  wg.drawImage(src, c.x * k, c.y * k, c.w * k, c.h * k);
  return new Sampler(wg.getImageData(0, 0, work.width, work.height), k);
}

// ---- Scan ---------------------------------------------------------------------
function freeze(src, sw, sh) {
  const c = document.createElement('canvas'), k = Math.min(2, dpr);
  c.width = W * k; c.height = H * k;
  const m = cover(sw, sh); c.getContext('2d').drawImage(src, m.x * k, m.y * k, m.w * k, m.h * k);
  const cam = { w: W, h: H, f: m.f };
  const smp = sampler(src, sw, sh, W, H, 200 / Math.min(W, H));
  // Erst über die Felder, sonst (z. B. Würfel ohne schwarze Ränder) über den Rahmen
  const hit = findCube(cam, smp).cube, fine = hit && hit.pairs.length >= 9 && relabel(hit, nearestSym(hit.R, R0)[0]);
  frozen = { img: c, cam, smp, w: W, h: H };
  pts = framePoints(fine ? projectR(fine.p, fine.R, cam) : projector(fitScan(cam, smp).p, cam));
  frozen.rgb = readColors(smp, pts);
  if (navigator.vibrate) navigator.vibrate(20);
  stopCamera(); go('adjust');
}
// Skaliert ein eingefrorenes Foto, falls sich die Bühne danach geändert hat
const fz = () => { const k = Math.min(W / frozen.w, H / frozen.h); return { k, x: (W - frozen.w * k) / 2, y: (H - frozen.h * k) / 2 }; };

function acceptShot() {
  shots[shot] = { rgb: frozen.rgb, img: frozen.img, w: frozen.w, h: frozen.h, pts };
  if (shot === 0) { shot = 1; return enterScan(); }
  const r = classify([...shots[0].rgb, ...shots[1].rgb], LAYOUTS);
  lab = LAYOUTS[r.roll].map(k => r.state[k]); scanned = null; log.reset(); unsure = r.doubt.map(k => LAYOUTS[r.roll].indexOf(k)); log.add(`Zwei Fotos, Abstand zum nächstbesten Würfel ${r.margin.toFixed(0)}`);
  derive(); sel = -1; side = 0;
  sel = r.sure ? -1 : unsure[0] ?? -1; side = Math.max(0, sel >> 2); if (!r.sure && !unsure.length) unsure = [...Array(24).keys()]; go(r.sure ? 'check' : 'face');
}
// Aus den (evtl. korrigierten) Farben das Modell und die Vergleichsfarben für die Kamera ableiten.
// Das zweite Foto darf in jeder der drei Haltungen entstanden sein.
function derive() {
  const all = (pics ? [LAYOUTS[0].map((_, i) => i)] : LAYOUTS).map(l => { const st = Array(24).fill(-1); l.forEach((k, i) => { st[k] = lab[i]; }); return st; });
  state = all.find(st => !parseState(st).error) ?? all[0];
  const px = pics ? pics.flatMap(q => q?.rgb ?? [null, null, null, null]) : shots.length > 1 ? [...shots[0].rgb, ...shots[1].rgb] : null;
  if (!px) { refs = DEFAULT_REFS; return; }
  const f = px.map((c, i) => !c ? [] : pics ? pics[i >> 2].seen[i % 4] : [feature(...c)]);
  refs = DEFAULT_REFS.map((d, c) => { const m = f.filter((_, i) => lab[i] === c).flat(); return m.length ? m : d; });
}
async function enterLive() {
  shots = []; pics = null; shot = 0;
  if (!await startCamera()) return go('nocam');
  light = { state: 'offen', note: '' }; scan = new LiveScan(); lastFrame = -1; keepAwake(true); go('live');
}
// Fünf Seiten reichen, die sechste folgt aus den anderen. Geht es nicht auf, weiter scannen.
let lastSort = 0, lastTry = 0, unsure = [];
function finishLive(now, force = false) {
  const all = scan.done || force; if (!all && now - lastTry < 700) return; lastTry = now;
  const got = scan.shots;
  const r = scan.sort(false);
  if (!r.sure && !all) return; // im Zweifel lieber noch die sechste Seite sehen
  pics = got; pics.forEach((q, f) => { if (q) { q.count = scan.hits[f]; q.tilt = scan.tilt[f]; } if (q) q.seen = scan.known.slice(f * 4, f * 4 + 4).map(v => v ?? []); });
  scan = null; stopCamera(); navigator.vibrate?.([40, 50, 40]);
  lab = r.state; scanned = [...lab]; log.reset(); unsure = r.doubt; log.add(light.note); log.add(`Live-Scan fertig, Abweichung ${r.cost.toFixed(0)}, Abstand zum nächstbesten Würfel ${r.margin.toFixed(0)}, unsichere Felder ${r.doubt.join(',') || 'keine'}, Bilder je Seite ${pics.map(q => q ? q.count : 0).join('/')}`);
  derive(); sel = -1; side = 0; sel = r.sure ? -1 : unsure[0] ?? -1; side = Math.max(0, sel >> 2); if (!r.sure && !unsure.length) unsure = [...Array(24).keys()]; go(r.sure ? 'check' : 'face');
}
async function enterScan() { go((await startCamera()) ? 'scan' : 'nocam'); }

$('#file').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const b = await createImageBitmap(f); freeze(b, b.width, b.height); }
  catch { note = 'Dieses Bild lässt sich nicht öffnen. Nimm ein JPG oder PNG.'; go('nocam'); }
});

// ---- Prüfen ------------------------------------------------------------------
function checkCams() {
  const wide = W > H, w = wide ? W / 2 : W, h = wide ? H : H / 2;
  return [0, 1].map(i => {
    const cam = { w: W, h: H, f: 1400 }, x = wide ? w * (i + .5) : W / 2, y = wide ? H / 2 + 12 : h * (i + .5) + 12;
    return projector([x, y, Math.log(Math.min(w * .27, (h - 34) * .285)), 0, 0, 0], cam);
  });
}
const slot = n => pics ? LAYOUTS[0][n] : n;
const viewOf = i => STICKERS.map((_, v) => v < 12 ? lab[slot(i * 12 + v)] : -1);

// Eine Seite groß: Foto auf die Fläche gezoomt, darin die erkannte Farbe je Feld
function faceGeo() {
  let s, quads;
  const box = h => [[-h, -h], [h, -h], [h, h], [-h, h]];
  if (pics) { s = pics[side]; const X = homography(s ? s.pts : [[0, 0], [100, 0], [100, 100], [0, 100]]); quads = h => FACE[side].uv.map(([u, v]) => box(h).map(([x, y]) => X(u + x / 2, v + y / 2))); }
  else {
    s = shots[side < 3 ? 0 : 1];
    const p = s?.pts ?? framePoints(projector([200, 200, Math.log(95), 0, 0, 0], { w: 400, h: 400, f: 900 }));
    quads = h => stickerPoints(p, box(h)).slice((side % 3) * 4, (side % 3) * 4 + 4);
  }
  const all = quads(.5).flat(), xs = all.map(q => q[0]), ys = all.map(q => q[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 40) / (x1 - x0), (H - 40) / (y1 - y0));
  const T = q => [W / 2 + (q[0] - (x0 + x1) / 2) * k, H / 2 + (q[1] - (y0 + y1) / 2) * k];
  return { s, k, T, full: quads(.5).map(q => q.map(T)), chip: quads(.29).map(q => q.map(T)) };
}
const poly = (q) => { g.beginPath(); q.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); };
function drawFace() {
  const { s, k, T, full, chip } = faceGeo();
  if (s) {
    const o = T([0, 0]); g.drawImage(s.img, o[0], o[1], s.w * k, s.h * k);
    g.beginPath(); g.rect(0, 0, W, H); full.forEach(q => { g.moveTo(...q[0]); for (const p of q.slice(1)) g.lineTo(...p); g.closePath(); });
    g.fillStyle = 'rgba(230,232,236,.82)'; g.fill('evenodd');
  } else full.forEach(q => { poly(q); g.fillStyle = '#17181b'; g.fill(); });
  g.lineJoin = 'round';
  chip.forEach((q, i) => {
    const n = side * 4 + i, on = n === sel;
    poly(q); g.lineWidth = on ? 16 : 7; g.strokeStyle = '#fff'; g.stroke();
    if (on) { g.lineWidth = 9; g.strokeStyle = '#e6007e'; g.stroke(); }
    g.fillStyle = lab[n] < 0 ? '#8b8f98' : COLORS[lab[n]].hex; g.fill();
  });
}
function problem() {
  const e = parseState(state);
  if (!e.error) return '';
  if (e.error === 'missing') return `Noch ${state.filter(c => c < 0).length} Felder ohne Farbe. Tippe ein Feld an und wähle die Farbe.`;
  if (e.error === 'count') {
    const many = e.count.findIndex(c => c > 4), few = e.count.findIndex(c => c < 4);
    return `${COLORS[many].name} kommt ${e.count[many]}-mal vor, ${COLORS[few].name} ${e.count[few]}-mal. Jede Farbe gehört genau 4-mal auf den Würfel.`;
  }
  if (e.error === 'corner') return 'Eine Ecke hat eine unmögliche Farbkombination. Meist sind zwei ähnliche Farben vertauscht, etwa Rot und Orange.';
  return 'Mit diesen Farben ist der Würfel nicht lösbar. Stimmen alle Felder, wurde eine Ecke von Hand verdreht.';
}

// ---- Lösen -------------------------------------------------------------------
function plan(from) {
  moves = solve(from); if (!moves) return false;
  states = [from]; for (const m of moves) states.push(applyMove(states.at(-1), m));
  step = 0; return true;
}
let adapted = 0, unknown = 0, sureAt = -1e9, poseAt = -1e9, hiddenSince = 0, scanned = null, before_ = '';
// Der echte Würfel zeigt eine andere Stellung als gedacht: von dort neu lösen.
function adopt(now, st, why) {
  log.add(`${why}: ${sides(st)}`);
  if (isSolved(st)) { moves = []; states = [st]; return finish(); }
  if (!plan(st)) return log.add('nicht lösbar');
  log.add('neuer Plan: ' + moves.map(m => m.name).join(' '));
  tracker.expect(states, step); turnedShown = false; t0 = now; hiddenSince = 0; render();
}
// Seitenname nach dem, was man gerade im Bild sieht
function sideWord(face, R) {
  const n = FACE[FACES_ORDER.indexOf(face)].n, [x, y, z] = R.map(q => q[0] * n[0] + q[1] * n[1] + q[2] * n[2]);
  return z > .74 ? 'Vordere Seite' : Math.abs(y) > Math.abs(x) ? (y > 0 ? 'Obere Seite' : 'Untere Seite') : x > 0 ? 'Rechte Seite' : 'Linke Seite';
}
const chip = m => VIEW[FACES_ORDER.indexOf(m.face)].map(k => states[step][k]);
const FACES_ORDER = ['U', 'F', 'R', 'D', 'B', 'L'];
function finish() {
  log.add('Ende, erwartet gelöst: ' + sides(states.at(-1))); stopCamera(); keepAwake(false); go('done'); }
async function startSolve() {
  if (!plan(state)) return;
  adapted = 0; sureAt = -1e9; poseAt = performance.now(); seenNow = null; log.add('Lösung ab ' + sides(state)); log.add('Plan: ' + moves.map(m => m.name).join(' '));
  total = moves.length; if (!moves.length) return go('done');
  tracker = new SolveView(refs); tracker.expect(states, 0); turnedShown = false; t0 = performance.now();
  live = await startCamera(); keepAwake(true); go('solve');
}
function next() {
  log.add(`Weiter nach Zug ${step + 1} ${moves[step].name}${turnedShown ? ' (Zug erkannt)' : live ? ' (Zug NICHT erkannt)' : ' (ohne Kamera)'}`);
  step++; adapted = 0; turnedShown = false; tracker.expect(states, Math.min(step, moves.length - 1)); t0 = performance.now();
  if (step >= moves.length) finish(); else render();
}
const SIDE = { U: 'Obere Seite', F: 'Vordere Seite', R: 'Rechte Seite' };
// Feste Haltung ohne Kamera: F vorne, U oben, R rechts. Bleibt über alle Züge gleich.
const HOLD = mul(R0, rot([0, .42, 0]));
const HOW = { 1: 'eine Vierteldrehung im Uhrzeigersinn', 2: 'eine halbe Drehung', 3: 'eine Vierteldrehung gegen den Uhrzeigersinn' };

// ---- Oberfläche --------------------------------------------------------------
function go(m) { mode = m; if (m !== 'adjust') frozen = null; if (m !== 'nocam') note = ''; render(); }
const button = (act, label, cls = '', extra = '') => `<button data-act="${act}" class="${cls}" ${extra}>${label}</button>`;
function render() {
  tools.innerHTML = ''; mini.hidden = true; $('#minicap').hidden = $('#play').hidden = true; status.hidden = true;
  let h = '';
  if (mode === 'home') h = `<h1>Zwei mal Zwei</h1><p>Drehe deinen 2×2-Würfel vor der Kamera, bis alle Seiten erfasst sind. Danach zeigt sie dir Zug für Zug, was du drehen musst.</p>
    <div class="row">${button('scan', 'Würfel scannen', 'main')}</div><div class="links">${button('manual', 'Farben selbst eingeben', 'text')}<p>Version ${VERSION}</p></div>`;
  if (mode === 'live') h = `<h2 id="livehead"></h2><p id="livetext"></p>
    <div class="row">${button('home', 'Zurück')}${button('photos', 'Zwei Fotos stattdessen')}<button data-act="endscan" id="endscan" class="main" hidden>Farben prüfen</button></div>`;
  if (mode === 'nocam') h = `<h2>${shot ? 'Zweites' : 'Erstes'} Foto aufnehmen</h2><p class="${note ? 'warn' : ''}">${note || (shot ? 'Kippe den Würfel halb nach hinten, bis die gegenüberliegende Ecke zu dir zeigt. ' : 'Halte eine Ecke zur Kamera, sodass drei Seiten zu sehen sind. ') + 'Hier ist keine Kamera freigegeben, ein Foto geht genauso.'}</p>
    <div class="row">${button('home', 'Zurück')}${button('file', 'Foto wählen', 'main')}</div><div class="links">${button('manual', 'Farben selbst eingeben', 'text')}</div>`;
  if (mode === 'scan') {
    h = shot ? `<h2>Jetzt die andere Ecke</h2><p>Kippe den Würfel eine halbe Drehung nach hinten. Links bleibt links. Dabei nichts verdrehen.</p>`
      : `<h2>Eine Ecke zur Kamera</h2><p>Bringe den Würfel in den Rahmen, sodass drei Seiten zu sehen sind. Merke dir, welche Seite oben liegt.</p>`;
    h += `<div class="row">${button('home', 'Zurück')}${button('snap', `Foto ${shot + 1} aufnehmen`, 'main')}</div><div class="links">${button('file', 'Vorhandenes Foto wählen', 'text')}</div>`;
    mini.hidden = !shot; mini.className = '';
  }
  if (mode === 'adjust') h = `<h2>Liegt der Rahmen genau?</h2><p>Die Kreise zeigen die erkannten Farben. Ziehe die Eckpunkte zurecht, wenn der Rahmen nicht passt.</p>
    <div class="row">${button('retake', 'Neues Foto')}${button('accept', 'Rahmen passt', 'main')}</div>`;
  if (mode === 'face') {
    const n = c => lab.filter(v => v === c).length, where = ['obere', 'linke', 'rechte'][side % 3];
    h = `<h2>${pics ? `Seite ${side + 1} von 6` : (side < 3 ? (shots.length > 1 ? 'Foto 1' : 'Vorne') : (shots.length > 1 ? 'Foto 2' : 'Halb nach hinten gekippt')) + `: ${where} Seite`}</h2>
      <p>${unsure.some(i => i >> 2 === side) ? 'Diese Seite ist nicht eindeutig. Bitte mit dem Würfel vergleichen.' : pics && !pics[side] ? 'Diese Seite war nicht zu sehen, die App hat sie aus den anderen berechnet.' : pics || shots.length > 1 ? 'Innen die erkannte Farbe, außen dein Foto. Feld antippen, dann Farbe wählen.' : 'Feld antippen, dann Farbe wählen.'}</p>
      <div class="palette">${COLORS.map((c, i) => button('color', n(i), lab[sel] === i ? 'on' : '', `data-c="${i}" aria-label="${c.name}, ${n(i)} von 4" style="background:${c.hex};color:${[0, 3, 5].includes(i) ? '#17181b' : '#fff'}"`)).join('')}</div>
      <p class="small${COLORS.some((_, i) => n(i) > 4) ? ' warn' : ''}">${COLORS.some((_, i) => n(i) > 4) ? COLORS.map((c, i) => n(i) > 4 ? `${c.name} ist ${n(i)}-mal vergeben, richtig sind 4.` : '').join(' ') : `${pics ? '' : `Seite ${side + 1} von 6. `}Jede Farbe kommt genau 4-mal vor.`}</p>
      <div class="row">${button('prevside', 'Zurück')}${button('nextside', side < 5 ? 'Seite passt' : 'Zur Übersicht', 'main')}</div>`;
    tools.innerHTML = button('overview', 'Übersicht');
  }
  if (mode === 'check') {
    const p = problem();
    h = `<h2>${p ? 'Farben anpassen' : 'Stimmen die Farben?'}</h2>${p ? `<p class="warn">${p}</p>` : '<p>Vergleiche mit deinem Würfel. Tippe auf eine Seite, um sie zu korrigieren.</p>'}
      <div class="row">${button('faces', 'Seiten anpassen', p ? 'main' : '')}${button('solve', 'Lösung zeigen', p ? '' : 'main', p ? 'disabled' : '')}</div>
      <div class="links">${button('home', 'Von vorn', 'text')}</div>`;
    tools.innerHTML = button('debug', 'Debug');
  }
  if (mode === 'solve') {
    const m = moves[step];
    h = `<ol class="steps" aria-label="Zug ${step + 1} von ${moves.length}">${moves.map((q, i) => `<li class="${i < step ? 'done' : i === step ? 'now' : ''}">${i <= step ? q.name : ''}</li>`).join('')}</ol>
      <div class="turn"><div class="chip" role="img" aria-label="Seite mit ${chip(m).map(c => COLORS[c].name).join(', ')}">${chip(m).map(c => `<i style="background:${COLORS[c].hex}"></i>`).join('')}</div><h2>Diese Seite: ${HOW[m.turns]}</h2></div>
      <div class="links"><p>Zug ${step + 1} von ${moves.length}, <span id="turnside">${SIDE[m.face]}</span></p>${button('scan', 'Passt nicht', 'text')}</div>
      <div class="row">${button('back', 'Zurück', '', step ? '' : 'disabled')}${button('next', step + 1 < moves.length ? 'Nächster Hinweis' : 'Fertig', 'main')}</div>`;
    tools.innerHTML = button('debug', 'Debug') + button('toggle', live ? 'Ohne Kamera' : 'Mit Kamera');
    mini.hidden = $('#minicap').hidden = !live; mini.className = 'big';
  }
  if (mode === 'done') tools.innerHTML = button('debug', 'Debug');
  if (mode === 'done') h = `<h2>${total ? 'Gelöst!' : 'Dein Würfel ist schon gelöst'}</h2><p>${total ? 'Sieht dein Würfel anders aus, ging unterwegs etwas daneben. Scanne ihn neu, die App löst ihn von dort weiter.' : 'Verdrehe ihn und scanne ihn noch einmal.'}</p>
    <div class="row">${moves.length ? button('undo', 'Letzter Zug') : ''}${button('scan', 'Neuer Scan', 'main')}</div>`;
  panel.innerHTML = h; panel.className = mode === 'live' ? 'slim' : '';
  resize();
}
function setStatus(text, ok) { status.hidden = !text; if (status.textContent !== text) status.textContent = text; status.className = ok ? 'ok' : ''; }

const ACT = {
  home() { stopCamera(); keepAwake(false); shot = 0; go('home'); },
  scan: enterLive,
  photos() { scan = pics = null; shot = 0; shots = []; enterScan(); },
  manual() { unsure = []; stopCamera(); shots = []; pics = null; lab = Array(24).fill(-1); derive(); side = 0; sel = 0; go('face'); },
  faces() { side = 0; sel = Math.max(-1, lab.indexOf(-1)); if (sel > 0) side = sel >> 2; go('face'); },
  overview() { sel = -1; go('check'); },
  nextside() { if (side === 5) return ACT.overview(); side++; sel = lab.slice(side * 4, side * 4 + 4).includes(-1) ? lab.indexOf(-1, side * 4) : -1; render(); },
  prevside() { sel = -1; if (side === 0) return go('check'); side--; render(); },
  file() { $('#file').click(); },
  snap() { if (video.videoWidth) freeze(video, video.videoWidth, video.videoHeight); },
  retake: enterScan,
  accept: acceptShot,
  color(b) {
    if (sel < 0) return setStatus('Erst ein Feld antippen');
    log.add(`Feld ${sel} von Hand: ${COLORS[lab[sel]]?.name ?? 'leer'} zu ${COLORS[+b.dataset.c].name}`); lab[sel] = +b.dataset.c; unsure = unsure.filter(i => i !== sel); derive();
    // Beim Eingeben von Hand weiter zum nächsten leeren Feld, beim Korrigieren stehen bleiben
    const e = lab.indexOf(-1, sel) >= 0 ? lab.indexOf(-1, sel) : lab.indexOf(-1);
    if (e >= 0) { sel = e; side = e >> 2; } else if (!shots.length && !pics) return ACT.overview();
    render();
  },
  solve: startSolve, next,
  debug: openDebug, play: playTurn,
  endscan() { finishLive(performance.now(), true); },
  back() { log.add('Zurück'); step--; turnedShown = false; tracker.expect(states, step); t0 = performance.now(); render(); },
  async undo() { step = moves.length - 1; turnedShown = false; tracker = new SolveView(refs); tracker.expect(states, step); live = await startCamera(); keepAwake(true); poseAt = t0 = performance.now(); go('solve'); },
  async toggle(b) {
    if (live) { live = false; stopCamera(); } else { live = await startCamera(); if (!live) { render(); setStatus('Keine Kamera freigegeben'); return; } tracker.bad = 99; tracker.pose = null; seenNow = null; poseAt = performance.now(); }
    render();
  },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) ACT[b.dataset.act](b); });

// ---- Finger ------------------------------------------------------------------
const fingers = new Map();
const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const inside = (p, q) => { let c = false; for (let i = 0, j = q.length - 1; i < q.length; j = i++) if ((q[i][1] > p[1]) !== (q[j][1] > p[1]) && p[0] < (q[j][0] - q[i][0]) * (p[1] - q[i][1]) / (q[j][1] - q[i][1]) + q[i][0]) c = !c; return c; };
stage.addEventListener('pointerdown', e => {
  if (e.target.closest('button')) return;
  const p = local(e);
  if (mode === 'check') {
    checkCams().forEach((pr, i) => STICKERS.slice(0, 12).forEach((s, v) => { if (inside(p, stickerQuad(s, 0).map(pr))) { sel = slot(i * 12 + v); side = sel >> 2; go('face'); } }));
  } else if (mode === 'face') {
    const i = faceGeo().full.findIndex(q => inside(p, q)); if (i >= 0) { sel = side * 4 + i; render(); }
  } else if (mode === 'adjust') {
    stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, p);
    if (fingers.size === 1) { const f = fz(); let d = 34; active = -1; pts.forEach((q, i) => { const r = Math.hypot(q[0] * f.k + f.x - p[0], q[1] * f.k + f.y - p[1]); if (r < d) { d = r; active = i; } }); }
    else active = -1;
  } else playTurn();
});
stage.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId) || mode !== 'adjust') return;
  const old = [...fingers.values()].map(v => [...v]); fingers.set(e.pointerId, local(e)); const now = [...fingers.values()], k = fz().k;
  if (now.length === 1) {
    const d = [(now[0][0] - old[0][0]) / k, (now[0][1] - old[0][1]) / k];
    pts = pts.map((q, i) => active < 0 || active === i ? [q[0] + d[0], q[1] + d[1]] : q);
  } else { // zwei Finger: schieben, zoomen, drehen
    const f = fz(), un = v => [(v[0] - f.x) / k, (v[1] - f.y) / k], [a, b] = old.map(un), [c, d] = now.map(un);
    const u = [b[0] - a[0], b[1] - a[1]], w = [d[0] - c[0], d[1] - c[1]], n = u[0] ** 2 + u[1] ** 2 || 1;
    const re = (u[0] * w[0] + u[1] * w[1]) / n, im = (u[0] * w[1] - u[1] * w[0]) / n;
    pts = pts.map(q => { const x = q[0] - a[0], y = q[1] - a[1]; return [c[0] + x * re - y * im, c[1] + x * im + y * re]; });
  }
  frozen.rgb = readColors(frozen.smp, pts);
});
for (const ev of ['pointerup', 'pointercancel']) stage.addEventListener(ev, e => { fingers.delete(e.pointerId); active = -1; });

// ---- Bild für Bild -----------------------------------------------------------
function resize() {
  const r = stage.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1);
  if (r.width === W && r.height === H && d === dpr) return;
  W = r.width; H = r.height; dpr = d; view.width = W * d; view.height = H * d;
}
new ResizeObserver(resize).observe(stage);
const ease = t => t < .5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2;
const spin = m => [90, 180, -90][m.turns - 1];
const fullCam = () => ({ w: W, h: H, f: Math.max(W, H) * 1.6 });
const cubePose = (k = .26, rv = [0, 0, 0]) => [W / 2, H / 2, Math.log(Math.min(W, H) * k), ...rv];

function drawMini(st, rv, turn = null, R = null) {
  const z = mini.clientWidth || 104, s = Math.round(z * dpr); if (mini.width !== s) { mini.width = mini.height = s; }
  const m = mini.getContext('2d'); m.setTransform(dpr, 0, 0, dpr, 0, 0); m.clearRect(0, 0, z, z);
  const p = [z / 2, z * (turn ? .45 : .5), Math.log(z * (turn ? .225 : .26))], cam = { w: z, h: z, f: z * 2.5 };
  drawCube(m, R ? projectR(p, R, cam) : rv ? projector([...p, ...rv], cam) : projectR(p, HOLD, cam), st, turn);
}
// Kippen um die waagerechte Bildachse, oben nach hinten
const tilt = a => [-a, 0, 0];

function frame(now) {
  requestAnimationFrame(frame);
  if (!W || !H) return;
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (mode === 'home' || mode === 'done' || mode === 'nocam') {
    const pr = projector(cubePose(.27, [0, calm ? 0 : Math.sin(now / 2400) * .22, 0]), fullCam());
    if (mode === 'done') drawCube(g, pr, states.at(-1) ?? state);
    else if (mode === 'nocam' && shot) drawCube(g, projector(cubePose(.27, tilt(calm ? 0 : Math.PI * ease((now / 2600) % 1))), fullCam()), seen());
    else {
      if (demo.i >= demo.seq.length) { demo.seq = Array.from({ length: 6 }, () => MOVES[Math.random() * 9 | 0]); demo.seq.push(...solve(demo.seq.reduce(applyMove, demo.st))); demo.i = 0; demo.t = now; }
      const m = demo.seq[demo.i], t = (now - demo.t) / 1100;
      if (t >= 1 && !calm) { demo.st = applyMove(demo.st, m); demo.i++; demo.t = now; drawCube(g, pr, demo.st); }
      else drawCube(g, pr, demo.st, calm ? null : { face: m.face, angle: spin(m) * ease(Math.min(1, t * 1.6)) });
    }
  } else if (mode === 'scan') {
    if (video.videoWidth) { const c = cover(video.videoWidth, video.videoHeight); g.drawImage(video, c.x, c.y, c.w, c.h); }
    const cam = { w: W, h: H, f: Math.max(W, H) * 1.1 };
    drawFrame(g, framePoints(projector(guidePose(cam), cam)));
    if (shot) drawMini(seen(), tilt(calm ? 0 : Math.PI * ease(Math.min(1, ((now / 2600) % 1) * 1.4))));
  } else if (mode === 'live') liveFrame();
  else if (mode === 'adjust') {
    const f = fz(); g.save(); g.translate(f.x, f.y); g.scale(f.k, f.k);
    g.drawImage(frozen.img, 0, 0, frozen.w, frozen.h);
    drawFrame(g, pts, { thin: true }); drawSamples(g, pts, frozen.rgb); drawHandles(g, pts, active); g.restore();
  } else if (mode === 'check') {
    const [a, b] = checkCams();
    drawCube(g, a, viewOf(0));
    drawCube(g, b, viewOf(1));
    g.fillStyle = '#565b66'; g.font = '500 15px Rubik, system-ui, sans-serif'; g.textAlign = 'left';
    const wide = W > H; const ph = shots.length > 1 && !pics; g.fillText(ph ? 'Foto 1' : 'Vorne', 16, 26); g.fillText(ph ? 'Foto 2' : 'Halb nach hinten gekippt', wide ? W / 2 + 16 : 16, wide ? 26 : H / 2 + 26);
  } else if (mode === 'face') drawFace();
  else if (mode === 'solve') solveFrame(now);
}
// Vorschau des ersten Fotos in gemessenen Farben für die Kipp-Animation
let seenMemo = null;
function seen() {
  if (seenMemo?.k === shots[0]) return seenMemo.st;
  const near = c => { const f = feature(...c); let b = 0, d = 1e9; DEFAULT_REFS.forEach((r, i) => { const e = Math.hypot(f[0] - r[0], f[1] - r[1], f[2] - r[2]); if (e < d) { d = e; b = i; } }); return b; };
  const st = STICKERS.map((_, i) => i < 12 && shots[0] ? near(shots[0].rgb[i]) : -1); seenMemo = { k: shots[0], st }; return st;
}

function liveFrame() {
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  const c = cover(vw, vh); g.drawImage(video, c.x, c.y, c.w, c.h);
  const cam = { w: W, h: H, f: c.f };
  if (video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    scan.update(cam, sampler(video, vw, vh, W, H, 230 / Math.min(W, H)), () => {
      const k = Math.min(1, 700 / Math.max(W, H)), cv = document.createElement('canvas'); cv.width = W * k; cv.height = H * k;
      cv.getContext('2d').drawImage(video, c.x * k, c.y * k, c.w * k, c.h * k); return { img: cv, w: W, h: H };
    });
  }
  const n = scan.hits.filter((_, f) => scan.sideDone(f)).length;
  // Erst wenn das Licht feststeht, zählen Messungen
  if (scan.locked && light.state === 'offen') freezeLight().catch(() => { light.state = 'fertig'; });
  scan.pause = light.state !== 'fertig';
  // Farben nach jeder neuen Messung neu zuordnen, höchstens zweimal pro Sekunde
  if (scan.fresh && performance.now() - lastSort > 500) { scan.sort(); lastSort = performance.now(); }
  if (scan.locked) {
    const pr = projectR(scan.pose.p, scan.pose.R, cam); g.lineJoin = 'round';
    FACE.forEach((F, f) => {
      if (F.n.reduce((a, v, i) => a + v * pr.eye[i], 0) <= 1.15) return;
      const done = scan.sideDone(f), quads = STICKERS.slice(f * 4, f * 4 + 4).map(q => stickerQuad(q, 0).map(pr));
      for (const [w, col] of [[7, 'rgba(20,21,24,.6)'], [3.5, done ? '#fff' : '#e6007e']]) for (const q of quads) { poly(q); g.lineWidth = w; g.strokeStyle = col; g.stroke(); }
      if (done) { const [x, y] = pr(F.n); g.beginPath(); g.arc(x, y, 17, 0, 7); g.fillStyle = '#17181b'; g.fill(); g.beginPath(); g.moveTo(x - 8, y); g.lineTo(x - 2, y + 6); g.lineTo(x + 8, y - 6); g.lineWidth = 4; g.lineCap = 'round'; g.strokeStyle = '#fff'; g.stroke(); }
    });
    // Erkannte Farbe in jedem gemessenen Feld, gestrichelt solange sie noch nicht eindeutig ist
    if (scan.guess) FACE.forEach((F, f) => {
      if (F.n.reduce((a, v, i) => a + v * pr.eye[i], 0) <= 1.15) return;
      for (let i = f * 4; i < f * 4 + 4; i++) if (scan.seen[i]) {
        const open = scan.guess.doubt.includes(i); poly(stickerQuad(STICKERS[i], .3).map(pr));
        g.lineWidth = 7; g.strokeStyle = '#17181b'; g.stroke(); g.fillStyle = COLORS[scan.guess.state[i]].hex; g.fill();
        g.lineWidth = 3; g.strokeStyle = '#fff'; if (open) g.setLineDash([4, 5]); g.stroke(); g.setLineDash([]);
      }
    });
    // Wasserwaage auf der vordersten Seite: Punkt in den Ring bringen, dann zählt die Farbe
    const L = scan.aim(cam);
    if (L) {
      const [x, y] = L.at, r = 26, l = Math.hypot(L.x, L.y), k = Math.min(1.7, l / Math.sin(18 * Math.PI / 180)) * (r - 9) / (l || 1);
      g.lineCap = 'round';
      for (const [w, col] of [[11, 'rgba(20,21,24,.75)'], [5, '#fff']]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = w; g.strokeStyle = col; g.stroke(); }
      if (L.part) { g.beginPath(); g.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + L.part * 2 * Math.PI); g.lineWidth = 6; g.strokeStyle = '#0a9f52'; g.stroke(); }
      g.beginPath(); g.arc(x + L.x * k, y + L.y * k, 9, 0, 7); g.fillStyle = L.straight ? '#0a9f52' : '#e6007e'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
    }
  } else { // Zielfeld für die erste Seite
    const a = Math.min(W, H) * .25; g.setLineDash([2, 11]); g.lineCap = 'round';
    for (const [w, col] of [[8, 'rgba(20,21,24,.6)'], [4, '#fff']]) { g.lineWidth = w; g.strokeStyle = col; g.strokeRect(W / 2 - a, H / 2 - a, 2 * a, 2 * a); }
    g.setLineDash([]);
  }
  const aim = scan.aim(cam), open = !!aim;
  const say = (id, t) => { const e = $(id); if (e && e.textContent !== t) e.textContent = t; };
  say('#livehead', n ? `${n} von 5 Seiten erfasst` : 'Halte eine Seite gerade in die Kamera');
  say('#livetext', !scan.locked ? (n ? 'Der Würfel ist aus dem Blick geraten. Zeige kurz eine Seite, die schon ein Häkchen hatte.' : 'Greife oben und unten an den Rändern, damit alle vier Felder frei bleiben.')
    : scan.pause ? 'Kurz so halten, die Kamera stellt das Licht fest ein.' : open && aim.straight ? 'Gut so, kurz ruhig halten.' : open ? 'Schau gerade auf diese Seite: Bring den Punkt in den Ring.'
    : n >= 5 ? 'Noch nicht ganz eindeutig. Zeige die letzte Seite, oder prüfe die Farben selbst.' : 'Seite erfasst. Weiter zur nächsten, immer gerade von vorne.');
  setStatus(!scan.locked ? 'Suche Würfel' : open && aim.straight ? 'Gerade, messe Farben' : 'Würfel erkannt', !!(open && aim.straight));
  const end = $('#endscan'), off = n < 5; if (end && end.hidden !== off) { end.hidden = off; panel.querySelector('[data-act=photos]').hidden = !off; }
  if (scan.enough && (scan.done || scan.guess?.sure)) finishLive(performance.now());
}

function solveFrame(now) {
  const m = moves[step], before = states[step], after = states[step + 1];
  const t = calm ? 1 : ((now - t0) / 1900) % 1;
  if (!live || now - poseAt > 3500) still(now, m, before);
  if (!live) return;
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  const c = cover(vw, vh); const away = now - poseAt > 3500; if (!away) g.drawImage(video, c.x, c.y, c.w, c.h);
  const cam = { w: W, h: H, f: c.f };
  if (video.currentTime !== lastFrame) {
    lastFrame = video.currentTime;
    seenNow = tracker.update(cam, sampler(video, vw, vh, W, H, 230 / Math.min(W, H)));
    const { state: st, kind, n, pose } = seenNow, tag = (kind ?? (pose ? 'unklar' : 'kein Würfel')) + (kind && kind !== 'before' && kind !== 'after' ? ' ' + sides(st) : '');
    if (n >= 3 || !kind) { if (tag !== before_ && (kind || now - sureAt > 1500)) { before_ = tag; log.add(`Kamera sieht: ${tag} (Zug ${step + 1} ${m.name})`); } }
    unknown = pose && !kind ? unknown + 1 : 0;
    if (kind) sureAt = now;
    if (kind || (pose && now - poseAt < 3500)) poseAt = now;
    if (kind === 'after' && n >= 3 && !turnedShown) { turnedShown = true; navigator.vibrate?.(40); panel.querySelector('[data-act=next]')?.classList.add('go'); }
    if (kind === 'before' && n >= 3 && turnedShown) { turnedShown = false; panel.querySelector('[data-act=next]')?.classList.remove('go'); }
    if ((kind === 'path' || kind === 'wrong') && n >= 8) { adapted = now; navigator.vibrate?.([30, 60, 30]); return adopt(now, st, 'Andere Stellung'); }
    // Zu drehende Seite ist von hier nicht zu sehen: Plan auf den Blickwinkel umschreiben
    if (kind === 'before' && n >= 3) {
      const see = facing(projectR(pose.p, pose.R, cam), FACE[FACES_ORDER.indexOf(m.face)].n);
      if (see > .13 || nearestSym(pose.R, R0)[0] === 0) hiddenSince = 0; else if (!hiddenSince) hiddenSince = now;
      if (hiddenSince && ((now - hiddenSince > 1200 && n >= 15) || (step === 0 && !turnedShown))) return adopt(now, tracker.turnTo(R0, st), 'Neuer Blickwinkel');
      if (n % 10 === 3) sayside(sideWord(m.face, pose.R));
    }
  }
  if (away && now - poseAt > 3500) return;
  // Pfeil nur zeigen, wenn die Stellung wirklich bestätigt ist
  const pose = seenNow?.pose, pr = pose ? projectR(pose.p, pose.R, cam) : null;
  const sure = pose && now - sureAt < 1200 && facing(pr, FACE[FACES_ORDER.indexOf(m.face)].n) > .1;
  if (turnedShown) { if (pr) drawFrame(g, framePoints(pr)); setStatus('Zug erkannt', true); }
  else {
    if (sure) drawTurn(g, pr, m, t); else drawFrame(g, framePoints(projector(guidePose(cam), cam)), { dash: true, alpha: .9 });
    setStatus(adapted && now - adapted < 6000 ? 'Würfel war anders gedreht. Weg neu berechnet.' : sure ? 'Würfel erkannt' : unknown > 60 || seenNow?.unsure ? 'Prüfe Stellung. Zeige drei Seiten möglichst ohne Glanz.' : 'Zeige drei Seiten des Würfels', false);
  }
  // Vorschau in der Haltung, in der man den Würfel gerade hält: Drehung abspielen, Ergebnis kurz stehen lassen
  const u = ((now - t0) / 3200) % 1, a = turnedShown ? 1 : calm ? 0 : ease(Math.max(0, Math.min(1, (u - .18) * 2.6)));
  mini.hidden = $('#minicap').hidden = false; $('#play').hidden = true; show.at = 0;
  drawMini(before, null, { face: m.face, angle: spin(m) * a }, sure || turnedShown ? pose?.R : null);
  const cap = $('#minicap'); if (cap) { const w = a < .02 ? 'vorher' : a > .98 ? 'nachher' : 'drehen'; if (cap.textContent !== w) cap.textContent = w; }
}
let seenNow = null;
function sayside(w) { const e = $('#turnside'); if (e && e.textContent !== w) e.textContent = w; }
// Ohne Kamera oder wenn das Handy weggelegt wurde: großer Würfel in fester Haltung
// Er steht still und zeigt die Ausgangslage. Erst ein Tippen spielt die Drehung einmal langsam ab,
// danach bleibt das Ergebnis stehen. Nochmal tippen führt zurück zum Anfang.
let show = { key: '', at: 0 };
function still(now, m, before) {
  mini.hidden = $('#minicap').hidden = true;
  const key = step + before.join(); if (show.key !== key) show = { key, at: 0 };
  const time = m.turns === 2 ? 4200 : 2800, u = !show.at ? 0 : calm ? 1 : Math.min(1, (now - show.at) / time), a = ease(u);
  const pose = cubePose(.235); pose[1] -= 16;
  const pr = projectR(pose, HOLD, fullCam());
  drawCube(g, pr, before, { face: m.face, angle: spin(m) * a });
  if (!show.at) drawTurn(g, pr, m, 1);
  const b = $('#play'), w = !show.at ? 'Drehung ansehen' : u < 1 ? 'Dreht…' : 'Zurück zum Anfang';
  b.hidden = false; if (b.textContent !== w) b.textContent = w;
  sayside(SIDE[m.face]); setStatus(!show.at ? 'So halten' : u < 1 ? 'Diese Seite drehen' : 'So sieht es danach aus', false);
}
function playTurn() { if (mode === 'solve' && !$('#play').hidden) show.at = show.at ? 0 : performance.now(); }

// ---- Debug ---------------------------------------------------------------------
function modelLab() { return pics ? lab : state; }
function cropSide(c, f, size, order) { // Seite entzerrt ins Quadrat zeichnen
  const q = pics[f], X = homography(q.pts), uv = order.map(k => FACE[f].uv[k % 4]), [a, b, d] = uv; // links oben, rechts oben, links unten
  const e = [2 * (b[0] - a[0]), 2 * (b[1] - a[1])], v = [2 * (d[0] - a[0]), 2 * (d[1] - a[1])], o = [a[0] - e[0] / 4 - v[0] / 4, a[1] - e[1] / 4 - v[1] / 4], N = 12, k = q.img.width / q.w;
  const P = (i, j) => { const p = X(o[0] + e[0] * i / N + v[0] * j / N, o[1] + e[1] * i / N + v[1] * j / N); return [p[0] * k, p[1] * k]; }, s = size / N;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const p = P(i, j), r = P(i + 1, j), l = P(i, j + 1), ax = r[0] - p[0], ay = r[1] - p[1], bx = l[0] - p[0], by = l[1] - p[1], D = ax * by - ay * bx; if (Math.abs(D) < 1e-6) continue;
    c.save(); c.beginPath(); c.rect(i * s, j * s, s + .7, s + .7); c.clip();
    const A = by * s / D, B = -ay * s / D, C = -bx * s / D, E = ax * s / D; c.transform(A, B, C, E, i * s - A * p[0] - C * p[1], j * s - B * p[0] - E * p[1]);
    c.drawImage(q.img, 0, 0); c.restore();
  }
}
globalThis.cubeTest = () => ({ pose: seenNow?.pose, move: moves[step] }); // nur für test/e2e.py
function openDebug() {
  const d = $('#debug'), text = report({ scanned, lab: modelLab(), pics, moves, states, step });
  d.querySelector('#dbgsides').replaceChildren(...sideRows(modelLab(), pics, cropSide)); d.querySelector('pre').textContent = text;
  d.showModal(); d.scrollTop = 0;
}
$('#dbgcopy').addEventListener('click', async e => {
  const b = e.currentTarget, t = $('#debug pre').textContent;
  try { await navigator.clipboard.writeText(t); b.textContent = 'Kopiert'; } catch { getSelection().selectAllChildren($('#debug pre')); b.textContent = 'Text ist markiert'; }
  setTimeout(() => { b.textContent = 'Text kopieren'; }, 2000);
});
$('#dbgclose').addEventListener('click', () => $('#debug').close());

render(); requestAnimationFrame(frame);
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
