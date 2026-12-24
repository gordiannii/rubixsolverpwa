// node test/scan.test.mjs – Würfel dreht sich vor künstlicher Kamera: Finger, Licht, Rauschen
import { STICKERS, FACES, FACE_NAMES, MOVES, SOLVED, COLORS, applyMove, classify } from '../js/cube.js';
import { projectR, rot, mul, Sampler } from '../js/vision.js';
import { LiveScan, FACE, facing } from '../js/scan.js';
const rnd = (a, b) => a + Math.random() * (b - a), pick = a => a[Math.floor(Math.random() * a.length)];
const cam = { w: 390, h: 480, f: 560 }, K = .6, W = Math.round(cam.w * K), H = Math.round(cam.h * K), IDX = new Map(STICKERS.map((s, i) => [s.face + s.p.join(), i]));
export function render(state, p, R, o) {
  const pr = projectR(p, R, { ...cam, f: o.f }), eye = pr.eye, Rt = [0, 1, 2].map(i => R.map(r => r[i])), d8 = new Uint8ClampedArray(W * H * 4), s = Math.exp(p[2]);
  const vis = FACE_NAMES.filter(F => FACES[F].reduce((a, v, i) => a + v * eye[i], 0) > 1).map(F => ({ F, n: FACES[F], ax: FACES[F].findIndex(v => v), L: .45 + .55 * Math.max(0, R.map(r => r.reduce((a, v, i) => a + v * FACES[F][i], 0)).reduce((a, v, i) => a + v * o.light[i], 0)) }));
  // Schräg gesehene Seiten spiegeln die Umgebung und verblassen, je Seite verschieden stark
  for (const v of vis) { const e = eye.map((q, i) => q - v.n[i]), k = e.reduce((a, q, i) => a + q * v.n[i], 0) / Math.hypot(...e); v.awb = o.awb?.[v.F] ?? [1, 1, 1]; v.gl = Math.min(.6, (o.gloss?.[v.F] ?? 0) * (1 - k) * 1.6); }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = (x + .5) / K, Y = (y + .5) / K, d = [(X - cam.w / 2) / o.f, (cam.h / 2 - Y) / o.f, -1], q = Rt.map(r => r[0] * d[0] + r[1] * d[1] + r[2] * d[2]);
    let col = Math.sin(X / o.tex) + Math.cos(Y / o.tex * 1.3) > .3 ? o.bg : o.bg2;
    for (const v of vis) {
      const sg = v.n[v.ax], t = (sg - eye[v.ax]) / q[v.ax]; if (t < 0) continue;
      const h = eye.map((e, i) => e + q[i] * t), a = [0, 1, 2].filter(i => i !== v.ax); if (a.some(i => Math.abs(h[i]) > 1)) continue;
      const pp = [0, 1, 2].map(i => i === v.ax ? sg : h[i] > 0 ? 1 : -1), e = Math.min(...a.map(i => Math.min(Math.abs(h[i]), 1 - Math.abs(h[i]))));
      // wie ein echter Würfel: schwarzer Rand, zur Mitte gerundete Felder, heller Spalt und Loch in der Mitte
      const [m1, m2] = a.map(i => Math.abs(h[i])), rad = .22, inn = o.gap, cr = m1 < inn + rad && m2 < inn + rad && Math.hypot(inn + rad - m1, inn + rad - m2) > rad;
      const hole = Math.hypot(m1, m2) < .11 || (m1 < o.slit && h[a[1]] > 0) || (m2 < o.slit && h[a[0]] < 0);
      col = hole ? [120, 115, 110].map(c => c * o.dim) : e < o.gap || cr ? [14, 13, 13] : PAINT[state[IDX.get(v.F + pp.join())]].map((c, i) => (c * v.L * (1 - v.gl) + 205 * v.gl) * o.wb[i] * v.awb[i] * o.dim); break;
    }
    for (const g of o.fingers) { const u = (X - p[0]) / s, w = (Y - p[1]) / s; if (((u - g[0]) / g[2]) ** 2 + ((w - g[1]) / g[3]) ** 2 < 1) col = [205, 155, 130]; }
    const k = (y * W + x) * 4; for (let j = 0; j < 3; j++) d8[k + j] = col[j] + rnd(-9, 9); d8[k + 3] = 255;
  }
  return new Sampler({ width: W, height: H, data: d8 }, K);
}
// Farbtöne eines echten Würfels: Rot und Orange liegen eng beieinander
const PAINT = COLORS.map(c => c.rgb); PAINT[2] = [175, 38, 36]; PAINT[5] = [245, 92, 42];
const D = Math.PI / 180, N = +process.argv[2] || 16;
for (const speed of [2, 4]) {
  let full = 0, right = 0, frames = 0, ms = 0, nf = 0, lost = 0, worst = 0; const why = [];
  for (let i = 0; i < N; i++) {
    let st = SOLVED; for (let k = 0; k < 20; k++) st = applyMove(st, pick(MOVES));
    const o = { f: rnd(480, 640), gap: rnd(.07, .12), slit: rnd(0, .025), awb: Object.fromEntries(FACE_NAMES.map(F => { const e = rnd(.65, 1.1); return [F, [e * rnd(.9, 1.1), e, e * rnd(.8, 1.15)]]; })), gloss: Object.fromEntries(FACE_NAMES.map(F => [F, rnd(0, 1)])), dim: pick([1, .8, .55]), light: (v => v.map(x => x / Math.hypot(...v)))([rnd(-.4, .4), rnd(.2, .8), .8]), wb: [1, rnd(.88, 1), rnd(.75, 1)], tex: rnd(20, 60), bg: [rnd(10, 170), rnd(10, 170), rnd(10, 160)], bg2: [rnd(10, 150), rnd(10, 150), rnd(10, 140)],
      fingers: [[-1.15, rnd(-.3, .6), .4, .3], [1.15, rnd(-.3, .6), .4, .3], [rnd(-.3, .3), 1.35, .3, .45]] };
    const scan = new LiveScan(); let R = rot([rnd(-.08, .08), rnd(-.08, .08), rnd(-.15, .15)]), t = 0, n = 0;
    // Weg: 3x zur Seite, dann oben und unten; an jeder Seite kurz halten
    const path = [[0, 0, 0], [0, -90, 0], [0, -90, 0], [0, -90, 0], [90, 0, 0], [-90, 0, 0], [-90, 0, 0]]; const size = rnd(.19, .27);
    for (const seg of path) {
      const len = Math.max(...seg.map(Math.abs)), ax = seg.map(v => v * D), steps = len ? Math.round(len / speed) : 25;
      for (let k = 0; k < steps + 14; k++) {
        if (k < steps && len) R = mul(rot(ax.map(v => v / steps)), R); t++;
        const w = [Math.sin(t / 17) * .1, Math.cos(t / 23) * .1, Math.sin(t / 31) * .08], p = [cam.w / 2 + 25 * Math.sin(t / 19), cam.h / 2 + 20 * Math.cos(t / 27), Math.log(cam.w * size) + .08 * Math.sin(t / 40)];
        const smp = render(st, p, mul(rot(w), R), o), a = performance.now(); scan.update(cam, smp, () => { const pr = projectR(p, mul(rot(w), R), cam); return { real: Math.acos(Math.min(1, Math.max(...FACE.map(F => facing(pr, F.n))))) / D }; }); ms += performance.now() - a; nf++; if (!scan.locked) { lost++; o.lost = (o.lost || 0) + 1; } 
      }
    }
    if (process.env.V) console.log('gap', o.gap.toFixed(2), 'slit', o.slit.toFixed(3), 'dim', o.dim, 'size', size.toFixed(2), 'tex', o.tex | 0, 'bg', o.bg.map(v => v | 0).join(), o.bg2.map(v => v | 0).join(), 'licht', o.light.map(v => v.toFixed(1)).join(), 'f', o.f | 0, 'verloren', o.lost || 0, scan.hits.join('/'));
    for (const s of scan.shots) if (s) worst = Math.max(worst, s.real);
    if (scan.enough && (scan.done || scan.sort(false).sure)) { full++; frames += n; const r = scan.sort(false); if (r.sure && r.state.every((c, k) => c === st[k])) right++; else why.push(r.sure ? 'FALSCH' : 'fragt nach'); } else why.push(scan.hits.join('/'));
  }
  console.log(`${speed}°/Bild: vollständig ${full}/${N}, richtig ${right}/${N}, ohne Halt ${(lost / nf * 100).toFixed(0)} %, ${(ms / nf).toFixed(1)} ms/Bild, schrägstes benutztes Bild ${worst.toFixed(0)}°`, why.join(' '));
}
