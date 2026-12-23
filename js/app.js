import { STICKERS, MOVES, SOLVED, COLORS, applyMove, solve, parseState, classify, feature } from './cube.js';
import { guidePose, projector, fitScan, Sampler, readColors, Tracker, LAYOUTS, stickerQuad } from './vision.js';
import { drawCube, drawFrame, framePoints, drawSamples, drawHandles, drawTurn } from './draw.js';

const $ = s => document.querySelector(s);
const view = $('#view'), stage = $('#stage'), panel = $('#panel'), video = $('#video'), mini = $('#mini'), status = $('#status'), tools = $('#tools');
const g = view.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEFAULT_REFS = COLORS.map(c => feature(...c.rgb));

let W = 0, H = 0, dpr = 1;
let mode = 'home', shot = 0, shots = [], frozen = null, pts = null, active = -1;
let state = Array(24).fill(-1), refs = DEFAULT_REFS, sel = -1, note = '';
let states = [], moves = [], step = 0, tracker = null, live = false, turnedShown = false, t0 = 0;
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
function stopCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }
async function keepAwake(on) {
  try { if (on && !wake) wake = await navigator.wakeLock?.request('screen'); else if (!on) { await wake?.release(); wake = null; } } catch { wake = null; }
}
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) { wake = null; if (stream) { stopCamera(); stage.dataset.resume = '1'; } }
  else if (stage.dataset.resume) { delete stage.dataset.resume; if (mode === 'scan' || (mode === 'solve' && live)) { if (!await startCamera()) cameraLost(); if (mode === 'solve') keepAwake(true); } }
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
  const fit = fitScan(cam, smp);
  frozen = { img: c, cam, smp, w: W, h: H };
  pts = framePoints(projector(fit.p, cam));
  frozen.rgb = readColors(smp, pts);
  if (navigator.vibrate) navigator.vibrate(20);
  stopCamera(); go('adjust');
}
// Skaliert ein eingefrorenes Foto, falls sich die Bühne danach geändert hat
const fz = () => { const k = Math.min(W / frozen.w, H / frozen.h); return { k, x: (W - frozen.w * k) / 2, y: (H - frozen.h * k) / 2 }; };

function acceptShot() {
  shots[shot] = frozen.rgb;
  if (shot === 0) { shot = 1; return enterScan(); }
  const r = classify([...shots[0], ...shots[1]], LAYOUTS);
  state = r.state; refs = r.refs; sel = -1;
  note = r.valid ? '' : 'Diese Farben ergeben noch keinen echten Würfel. Tippe auf falsche Felder und wähle die richtige Farbe.';
  go('check');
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
const secondView = st => STICKERS.map((_, v) => v < 12 ? st[LAYOUTS[0][12 + v]] : -1);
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
async function startSolve() {
  moves = solve(state); if (!moves) return;
  states = [state]; for (const m of moves) states.push(applyMove(states.at(-1), m));
  step = 0; if (!moves.length) return go('done');
  tracker = new Tracker(refs); turnedShown = false; t0 = performance.now();
  live = await startCamera(); keepAwake(true); go('solve');
}
function next() {
  step++; turnedShown = false; tracker.newStep(); t0 = performance.now();
  if (step >= moves.length) { stopCamera(); keepAwake(false); go('done'); } else render();
}
const SIDE = { U: 'Obere Seite', F: 'Linke Seite', R: 'Rechte Seite' };
const HOW = { 1: 'eine Vierteldrehung im Uhrzeigersinn', 2: 'eine halbe Drehung', 3: 'eine Vierteldrehung gegen den Uhrzeigersinn' };

// ---- Oberfläche --------------------------------------------------------------
function go(m) { mode = m; if (m !== 'adjust') frozen = null; if (m !== 'nocam' && m !== 'check') note = ''; render(); }
const button = (act, label, cls = '', extra = '') => `<button data-act="${act}" class="${cls}" ${extra}>${label}</button>`;
function render() {
  tools.innerHTML = ''; mini.hidden = true; status.hidden = true;
  let h = '';
  if (mode === 'home') h = `<h1>Zwei mal Zwei</h1><p>Fotografiere deinen 2×2-Würfel von zwei Seiten. Danach zeigt dir die Kamera Zug für Zug, was du drehen musst.</p>
    <div class="row">${button('scan', 'Würfel scannen', 'main')}</div><div class="links">${button('manual', 'Farben selbst eingeben', 'text')}</div>`;
  if (mode === 'nocam') h = `<h2>${shot ? 'Zweites' : 'Erstes'} Foto aufnehmen</h2><p class="${note ? 'warn' : ''}">${note || (shot ? 'Kippe den Würfel halb nach hinten, bis die gegenüberliegende Ecke zu dir zeigt. ' : 'Halte eine Ecke zur Kamera, sodass drei Seiten zu sehen sind. ') + 'Hier ist keine Kamera freigegeben, ein Foto geht genauso.'}</p>
    <div class="row">${button('home', 'Zurück')}${button('file', 'Foto wählen', 'main')}</div><div class="links">${button('manual', 'Farben selbst eingeben', 'text')}</div>`;
  if (mode === 'scan') {
    h = shot ? `<h2>Jetzt die andere Ecke</h2><p>Kippe den Würfel eine halbe Drehung nach hinten. Links bleibt links. Dabei nichts verdrehen.</p>`
      : `<h2>Eine Ecke zur Kamera</h2><p>Bringe den Würfel in den Rahmen, sodass drei Seiten zu sehen sind. Merke dir, welche Seite oben liegt.</p>`;
    h += `<div class="row">${button('home', 'Zurück')}${button('snap', `Foto ${shot + 1} aufnehmen`, 'main')}</div><div class="links">${button('file', 'Vorhandenes Foto wählen', 'text')}</div>`;
    mini.hidden = !shot;
  }
  if (mode === 'adjust') h = `<h2>Liegt der Rahmen genau?</h2><p>Die Kreise zeigen die erkannten Farben. Ziehe die Eckpunkte zurecht, wenn der Rahmen nicht passt.</p>
    <div class="row">${button('retake', 'Neues Foto')}${button('accept', 'Rahmen passt', 'main')}</div>`;
  if (mode === 'check') {
    const p = problem();
    h = `<h2>${p ? 'Farben ergänzen' : 'Stimmen die Farben?'}</h2>`;
    if (sel >= 0) h += `<div class="palette">${COLORS.map((c, i) => button('color', '', '', `data-c="${i}" aria-label="${c.name}" style="background:${c.hex}"`)).join('')}</div>`;
    h += p ? `<p class="warn">${note && sel < 0 ? note : p}</p>` : `<p>${sel >= 0 ? 'Farbe für das markierte Feld wählen.' : 'Vergleiche mit deinem Würfel. Zum Korrigieren auf ein Feld tippen.'}</p>`;
    h += `<div class="row">${button('home', 'Von vorn')}${button('solve', 'Lösung zeigen', 'main', p ? 'disabled' : '')}</div>`;
  }
  if (mode === 'solve') {
    const m = moves[step];
    h = `<ol class="steps" aria-label="Zug ${step + 1} von ${moves.length}">${moves.map((q, i) => `<li class="${i < step ? 'done' : i === step ? 'now' : ''}">${i <= step ? q.name : ''}</li>`).join('')}</ol>
      <h2>${SIDE[m.face]}: ${HOW[m.turns]}</h2>
      <p>Zug ${step + 1} von ${moves.length}. Halte den Würfel wie im ersten Foto.</p>
      <div class="row">${button('back', 'Zurück', '', step ? '' : 'disabled')}${button('next', step + 1 < moves.length ? 'Nächster Hinweis' : 'Fertig', 'main')}</div>`;
    tools.innerHTML = button('toggle', live ? '3D-Modell' : 'Kamera');
    mini.hidden = !live;
  }
  if (mode === 'done') h = `<h2>${moves.length ? `Gelöst in ${moves.length} ${moves.length === 1 ? 'Zug' : 'Zügen'}` : 'Dein Würfel ist schon gelöst'}</h2><p>${moves.length ? 'Kürzer geht es von deiner Stellung aus nicht.' : 'Verdrehe ihn und scanne ihn noch einmal.'}</p>
    <div class="row">${moves.length ? button('undo', 'Letzter Zug') : ''}${button('scan', 'Neuer Scan', 'main')}</div>`;
  panel.innerHTML = h;
  resize();
}
function setStatus(text, ok) { status.hidden = !text; if (status.textContent !== text) status.textContent = text; status.className = ok ? 'ok' : ''; }

const ACT = {
  home() { stopCamera(); keepAwake(false); shot = 0; go('home'); },
  scan() { shot = 0; shots = []; enterScan(); },
  manual() { stopCamera(); state = Array(24).fill(-1); refs = DEFAULT_REFS; sel = 0; go('check'); },
  file() { $('#file').click(); },
  snap() { if (video.videoWidth) freeze(video, video.videoWidth, video.videoHeight); },
  retake: enterScan,
  accept: acceptShot,
  color(b) {
    state = [...state]; state[sel] = +b.dataset.c; note = '';
    const order = [...LAYOUTS[0]]; // nach dem Setzen zum nächsten leeren Feld
    sel = order.find(i => state[i] < 0) ?? -1; render();
  },
  solve: startSolve, next,
  back() { step--; turnedShown = false; tracker.newStep(); t0 = performance.now(); render(); },
  async undo() { step = moves.length - 1; tracker.reset(); live = await startCamera(); keepAwake(true); t0 = performance.now(); go('solve'); },
  async toggle(b) {
    if (live) { live = false; stopCamera(); } else { live = await startCamera(); if (!live) { render(); setStatus('Keine Kamera freigegeben'); return; } tracker.reset(); }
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
    checkCams().forEach((pr, i) => STICKERS.slice(0, 12).forEach((s, v) => { if (inside(p, stickerQuad(s, 0).map(pr))) { sel = i ? LAYOUTS[0][12 + v] : v; render(); } }));
  } else if (mode === 'adjust') {
    stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, p);
    if (fingers.size === 1) { const f = fz(); let d = 34; active = -1; pts.forEach((q, i) => { const r = Math.hypot(q[0] * f.k + f.x - p[0], q[1] * f.k + f.y - p[1]); if (r < d) { d = r; active = i; } }); }
    else active = -1;
  }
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

function drawMini(st, rv = [0, 0, 0]) {
  const s = 104 * dpr; if (mini.width !== s) { mini.width = mini.height = s; }
  const m = mini.getContext('2d'); m.setTransform(dpr, 0, 0, dpr, 0, 0); m.clearRect(0, 0, 104, 104);
  drawCube(m, projector([52, 52, Math.log(27), ...rv], { w: 104, h: 104, f: 260 }), st);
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
  } else if (mode === 'adjust') {
    const f = fz(); g.save(); g.translate(f.x, f.y); g.scale(f.k, f.k);
    g.drawImage(frozen.img, 0, 0, frozen.w, frozen.h);
    drawFrame(g, pts, { thin: true }); drawSamples(g, pts, frozen.rgb); drawHandles(g, pts, active); g.restore();
  } else if (mode === 'check') {
    const [a, b] = checkCams();
    drawCube(g, a, state, null, sel);
    drawCube(g, b, secondView(state), null, sel < 0 ? -1 : LAYOUTS[0].slice(12).indexOf(sel));
    g.fillStyle = '#565b66'; g.font = '500 15px Rubik, system-ui, sans-serif'; g.textAlign = 'left';
    const wide = W > H; g.fillText('Vorne', 16, 26); g.fillText('Halb nach hinten gekippt', wide ? W / 2 + 16 : 16, wide ? 26 : H / 2 + 26);
  } else if (mode === 'solve') solveFrame(now);
}
// Vorschau des ersten Fotos in gemessenen Farben für die Kipp-Animation
let seenMemo = null;
function seen() {
  if (seenMemo?.k === shots[0]) return seenMemo.st;
  const near = c => { const f = feature(...c); let b = 0, d = 1e9; DEFAULT_REFS.forEach((r, i) => { const e = Math.hypot(f[0] - r[0], f[1] - r[1], f[2] - r[2]); if (e < d) { d = e; b = i; } }); return b; };
  const st = STICKERS.map((_, i) => i < 12 && shots[0] ? near(shots[0][i]) : -1); seenMemo = { k: shots[0], st }; return st;
}

function solveFrame(now) {
  const m = moves[step], before = states[step], after = states[step + 1];
  const t = calm ? 1 : ((now - t0) / 1900) % 1;
  if (!live) {
    const pr = projector(cubePose(.27), fullCam());
    const a = calm ? 0 : ease(Math.max(0, Math.min(1, (t - .15) * 1.7)));
    drawCube(g, pr, before, { face: m.face, angle: spin(m) * a });
    if (calm || t < .15 || a < .02) drawTurn(g, pr, m, 1); else drawTurn(g, pr, m, t, true);
    return;
  }
  const vw = video.videoWidth, vh = video.videoHeight; if (!vw) return;
  const c = cover(vw, vh); g.drawImage(video, c.x, c.y, c.w, c.h);
  const cam = { w: W, h: H, f: c.f };
  const ok = tracker.update(cam, sampler(video, vw, vh, W, H, 180 / Math.min(W, H)), before, after);
  const pr = projector(ok ? tracker.pose : guidePose(cam), cam);
  if (tracker.turned && ok) {
    drawFrame(g, framePoints(pr));
    if (!turnedShown) { turnedShown = true; navigator.vibrate?.(40); panel.querySelector('[data-act=next]')?.classList.add('go'); }
    setStatus('Zug erkannt', true);
  } else {
    if (!ok) drawFrame(g, framePoints(pr), { dash: true, alpha: .9 });
    drawTurn(g, pr, m, t);
    if (turnedShown && ok) { turnedShown = false; panel.querySelector('[data-act=next]')?.classList.remove('go'); }
    setStatus(ok ? 'Würfel erkannt' : 'Halte den Würfel wie im kleinen Bild in den Rahmen', false);
  }
  drawMini(tracker.turned ? after : before);
}

render(); requestAnimationFrame(frame);
if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
