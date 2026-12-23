// node test/vision.test.mjs – Würfel mit bekannter Pose in ein Bild rechnen und wiederfinden
import { STICKERS, MOVES, SOLVED, COLORS, applyMove, classify, FACES } from '../js/cube.js';
import { guidePose, projector, fitScan, Sampler, readColors, CORNER7, LAYOUTS, Tracker, rot, R0 } from '../js/vision.js';
const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
const cam = { w: 390, h: 520, f: 560 }, K = .5, W = cam.w * K, H = cam.h * K;
// Strahlverfolgung: echter Würfel, schwarze Fugen (oder keine), Licht, Rauschen, Hintergrund
export function render(state, map, pose, { f = cam.f, gap = .07, noise = 14 } = {}) {
  const c2 = { ...cam, f }, pr = projector(pose, c2), eye = pr.eye, Rt = [0, 1, 2].map(i => pr.R.map(r => r[i]));
  const data = new Uint8ClampedArray(W * H * 4), bg = [rnd(60, 200), rnd(60, 190), rnd(50, 180)], bg2 = bg.map(v => v * rnd(.6, 1.3));
  const light = { U: rnd(.85, 1.1), F: rnd(.55, .95), R: rnd(.55, .95) }, stripe = rnd(20, 60);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = [((x + .5) / K - cam.w / 2) / f, (cam.h / 2 - (y + .5) / K) / f, -1], q = Rt.map(r => r[0] * d[0] + r[1] * d[1] + r[2] * d[2]);
    let col = Math.floor((x + y * .4) / stripe) % 2 ? bg : bg2;
    for (const F of ['U', 'F', 'R']) {
      const n = FACES[F], ax = n.indexOf(1), t = (1 - eye[ax]) / q[ax]; if (t < 0) continue;
      const h = eye.map((v, i) => v + q[i] * t); const o = [0, 1, 2].filter(i => i !== ax);
      if (o.some(i => Math.abs(h[i]) > 1)) continue;
      const p = [0, 1, 2].map(i => i === ax ? 1 : h[i] > 0 ? 1 : -1);
      const edge = Math.min(...o.map(i => Math.min(Math.abs(h[i]), 1 - Math.abs(h[i]))));
      const i = STICKERS.slice(0, 12).findIndex(s => s.face === F && s.p.join() === p.join());
      col = edge < gap ? [24, 24, 26] : COLORS[state[map[i]]].rgb.map(v => v * light[F]); break;
    }
    const k = (y * W + x) * 4; for (let j = 0; j < 3; j++) data[k + j] = col[j] + rnd(-noise, noise); data[k + 3] = 255;
  }
  return new Sampler({ width: W, height: H, data }, K);
}
const jitter = (a) => { const g = guidePose(cam), s = Math.exp(g[2]); return [g[0] + rnd(-a, a) * s, g[1] + rnd(-a, a) * s, g[2] + rnd(-.8, .4) * a, rnd(-a, a) * .7, rnd(-a, a) * .7, rnd(-a, a) * .7]; };
const scramble = () => { let s = SOLVED; for (let i = 0; i < 20; i++) s = applyMove(s, pick(MOVES)); return s; };
for (const gap of [.07, 0]) {
  let good = 0, whole = 0, ms = 0, N = 40;
  for (let i = 0; i < N; i++) {
    const st = scramble(), roll = pick([0, 1, 2]); let rgb = [];
    for (const ph of [0, 1]) {
      const pose = jitter(.3), o = { f: rnd(480, 680), gap }, smp = render(st, LAYOUTS[roll].slice(ph * 12, ph * 12 + 12), pose, o);
      const t = performance.now(), fit = fitScan(cam, smp); ms += performance.now() - t;
      const a = CORNER7.map(projector(fit.p, cam)), b = CORNER7.map(projector(pose, { ...cam, f: o.f }));
      const e = Math.max(...a.map((p, k) => Math.hypot(p[0] - b[k][0], p[1] - b[k][1]))); if (e < 25) good++;
      rgb.push(...readColors(smp, a));
    }
    const r = classify(rgb, LAYOUTS); if (r.valid && r.roll === roll && r.state.every((c, k) => c === st[k])) whole++;
  }
  console.log(`Fuge ${gap}: Rahmen ${good}/${2 * N}, Würfel richtig ${whole}/${N}, ${(ms / 2 / N).toFixed(0)} ms je Foto`);
}
// Mehrdeutigkeit der Haltung
let amb = 0; const { parseState } = await import('../js/cube.js');
for (let i = 0; i < 500; i++) { const st = scramble(); if ([1, 2].some(k => { const r = Array(24); LAYOUTS[0].forEach((q, j) => { r[LAYOUTS[k][j]] = st[q]; }); return !parseState(r).error; })) amb++; }
console.log(`falsche Haltung unbemerkt möglich: ${amb}/500`);
// Verfolgen
let lock = 0, tot = 0, det = 0, fp = 0, err = 0, ms = 0; const N = 25;
for (let i = 0; i < N; i++) {
  const st = scramble(), mv = pick(MOVES), af = applyMove(st, mv), id = LAYOUTS[0].slice(0, 12);
  const s0 = render(st, id, guidePose(cam)); const cols = [...readColors(s0, CORNER7.map(projector(guidePose(cam), cam))), ...st.slice(12).map(c => COLORS[c].rgb.map(v => v * .8))];
  const refs = classify(cols, [[...Array(24).keys()]]).refs, tr = new Tracker(refs);
  const a = jitter(.4), b = jitter(.4);
  for (let k = 0; k < 40; k++) {
    const p = a.map((v, j) => v + (b[j] - v) * (.5 - .5 * Math.cos(k / 12))), smp = render(k < 22 ? st : af, id, p, { f: 610 });
    const t = performance.now(); tr.update(cam, smp, st, af); ms += performance.now() - t;
    if (k >= 10) { tot++; if (tr.locked) { lock++; const A = CORNER7.map(projector(tr.pose, cam)), B = CORNER7.map(projector(p, { ...cam, f: 610 })); err += A.reduce((s, q, z) => s + Math.hypot(q[0] - B[z][0], q[1] - B[z][1]), 0) / 7; } }
    if (k === 21 && tr.turned) fp++;
  }
  if (tr.turned) det++;
}
console.log(`Verfolgung: erkannt ${lock}/${tot} Bilder, Fehler ${(err / lock).toFixed(1)} px, Zug erkannt ${det}/${N}, Fehlalarm ${fp}, ${(ms / N / 40).toFixed(1)} ms/Bild`);
