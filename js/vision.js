// Pose des Würfels im Bild: Projektion, Einpassen beim Scan, Verfolgen beim Lösen.
import { STICKERS, FACES, stickerAt, feature, fdist } from './cube.js';

export const mul = (A, B) => A.map(r => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const app = (A, v) => A.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
export const tr = A => [0, 1, 2].map(i => [A[0][i], A[1][i], A[2][i]]);
export function rot(v) {
  const t = Math.hypot(...v); if (t < 1e-9) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const [x, y, z] = v.map(q => q / t), c = Math.cos(t), s = Math.sin(t), k = 1 - c;
  return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]];
}
const r2 = Math.SQRT1_2, r3 = 1 / Math.sqrt(3), r6 = 1 / Math.sqrt(6);
// Blick genau auf die Ecke oben-vorne-rechts: U oben, F links unten, R rechts unten.
export const R0 = [[r2, 0, -r2], [-r6, 2 * r6, -r6], [r3, r3, r3]];

// Zweites Foto: Würfel um die waagerechte Bildachse halb gekippt. Welcher echte
// Sticker liegt dann dort, wo der Rahmen U/F/R zeigt? Für alle drei möglichen
// Drehungen um die Raumdiagonale, die angeleitete zuerst.
const FLIP = mul(tr(R0), mul([[1, 0, 0], [0, -1, 0], [0, 0, -1]], R0)).map(r => r.map(Math.round));
export const LAYOUTS = [0, 1, 2].map(k => {
  const cyc = v => k === 0 ? v : k === 1 ? [v[2], v[0], v[1]] : [v[1], v[2], v[0]];
  return [...Array(12).keys(), ...STICKERS.slice(0, 12).map(s => stickerAt(app(FLIP, cyc(s.p)), app(FLIP, cyc(s.n))))];
});

// Kamera: {w, h, f} in Bühnenpixeln. Pose p: [x, y, ln Größe, Drehvektor].
export const guidePose = cam => [cam.w / 2, cam.h / 2, Math.log(Math.min(cam.w, cam.h * 0.92) * 0.235), 0, 0, 0];
export const projector = (p, cam) => projectR(p, mul(rot([p[3], p[4], p[5]]), R0), cam);
export function projectR(p, R, cam) {
  const s = Math.exp(p[2]), Z = cam.f / s;
  const tx = (p[0] - cam.w / 2) / s, ty = (cam.h / 2 - p[1]) / s;
  const pr = v => {
    const q = app(R, v), d = Z - q[2];
    return [cam.w / 2 + cam.f * (q[0] + tx) / d, cam.h / 2 - cam.f * (q[1] + ty) / d];
  };
  // Kameraposition in Würfelkoordinaten, für Sichtbarkeit
  pr.eye = app(tr(R), [-tx, -ty, Z]);
  pr.R = R;
  return pr;
}
export const add = (a, b, t = 1) => a.map((v, i) => v + b[i] * t);
export const other = n => n[1] ? [[1, 0, 0], [0, 0, 1]] : n[0] ? [[0, 1, 0], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0]];
export const center = s => add(s.p.map(v => v / 2), s.n, 0.5);
export function stickerQuad(s, inset = 0.07) {
  const [a, b] = other(s.n), c = center(s), h = 0.5 - inset;
  return [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => add(add(c, a, x), b, y));
}

// Die sieben sichtbaren Ecken in der Rahmenansicht (Mitte zuerst).
export const CORNER7 = [[1, 1, 1], [-1, 1, 1], [1, 1, -1], [1, -1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, 1]];
const at7 = v => CORNER7.findIndex(c => c.join() === v.join());

export function homography(q) { // Einheitsquadrat -> Viereck
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2, dx2 = x3 - x2, dy1 = y1 - y2, dy2 = y3 - y2, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3;
  const d = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / d, h = (dx1 * sy - sx * dy1) / d;
  return (u, v) => { const w = g * u + h * v + 1; return [((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / w, ((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / w]; };
}
// Punkte (u,v in -0.5..0.5 um die Stickermitte) aus den 7 Ecken.
export function stickerPoints(pts7, uv) {
  const H = {};
  return STICKERS.slice(0, 12).map(s => {
    const [a, b] = other(s.n);
    H[s.face] ??= homography([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => pts7[at7(add(add(s.n, a, x), b, y))]));
    const cu = (dot3(s.p, a) / 2 + 1) / 2, cv = (dot3(s.p, b) / 2 + 1) / 2;
    return uv.map(([u, v]) => H[s.face](cu + u / 2, cv + v / 2));
  });
}
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Bild mit schnellem Zugriff auf Farbmerkmale; Koordinaten in Bühnenpixeln.
export class Sampler {
  constructor(img, scale) { this.i = img; this.k = scale; }
  rgb(x, y) {
    const { width: w, height: h, data: d } = this.i;
    const X = Math.min(w - 1, Math.max(0, Math.round(x * this.k - .5))), Y = Math.min(h - 1, Math.max(0, Math.round(y * this.k - .5)));
    const o = (Y * w + X) * 4; return [d[o], d[o + 1], d[o + 2]];
  }
  // Hellster Farbkanal (d0) und Abstand zur nächsten schwarzen Kante in Pufferpixeln (dt).
  // Der Abstand zieht das Modell auch aus größerer Entfernung an die Kanten.
  prepare() {
    const { width: w, height: h, data: d } = this.i, N = w * h, a = this.d0 = new Uint8Array(N), t = new Uint8Array(N), b = new Uint8Array(N), D = this.dt = new Float32Array(N);
    for (let i = 0, o = 0; i < N; i++, o += 4) a[i] = Math.max(d[o], d[o + 1], d[o + 2]);
    const r = Math.round(Math.min(w, h) * .045);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let m = 0; for (let k = Math.max(0, i - r); k <= Math.min(w - 1, i + r); k += 2) { const v = a[j * w + k]; if (v > m) m = v; } t[j * w + i] = m; }
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { let m = 0; for (let k = Math.max(0, j - r); k <= Math.min(h - 1, j + r); k += 2) { const v = t[k * w + i]; if (v > m) m = v; } b[j * w + i] = m; }
    for (let i = 0; i < N; i++) D[i] = a[i] < 105 && a[i] < b[i] * .48 ? 0 : 99;
    for (let j = 1; j < h; j++) for (let i = 1; i < w - 1; i++) { const k = j * w + i; D[k] = Math.min(D[k], D[k - 1] + 1, D[k - w] + 1, D[k - w - 1] + 1.4, D[k - w + 1] + 1.4); }
    for (let j = h - 2; j >= 0; j--) for (let i = w - 2; i > 0; i--) { const k = j * w + i; D[k] = Math.min(D[k], D[k + 1] + 1, D[k + w] + 1, D[k + w + 1] + 1.4, D[k + w - 1] + 1.4); }
  }
  // Kantenabstand, weich zwischen den Pixeln
  dist(x, y) {
    if (!this.d0) this.prepare();
    const { width: w, height: h } = this.i, D = this.dt, X = Math.min(w - 1.01, Math.max(0, x * this.k - .5)), Y = Math.min(h - 1.01, Math.max(0, y * this.k - .5)), i = X | 0, j = Y | 0, u = X - i, v = Y - j, o = j * w + i;
    return (D[o] * (1 - u) + D[o + 1] * u) * (1 - v) + (D[o + w] * (1 - u) + D[o + w + 1] * u) * v;
  }
  index(x, y) {
    const { width: w, height: h } = this.i;
    if (!this.d0) this.prepare();
    return Math.min(h - 1, Math.max(0, Math.round(y * this.k - .5))) * w + Math.min(w - 1, Math.max(0, Math.round(x * this.k - .5)));
  }
  feat(c) { return feature(c[0], c[1], c[2]); }
  at(q) { const c = this.rgb(q[0], q[1]); return feature(c[0], c[1], c[2]); }
}
export const GRID7 = []; for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) GRID7.push([i * .085, j * .085]);
export const median = a => a.sort((x, y) => x - y)[a.length >> 1];
// Median gegen Glanzlichter und Logos.
export const readColors = (smp, pts7) => stickerPoints(pts7, GRID7).map(ps => {
  const c = ps.map(p => smp.rgb(...p)); return [0, 1, 2].map(k => median(c.map(v => v[k])));
});

// ---- Kosten ---------------------------------------------------------------
const VIS = STICKERS.slice(0, 12);
const IN9 = [], IN5 = [[0, 0], [-.3, -.3], [.3, -.3], [.3, .3], [-.3, .3]];
for (const x of [-.33, 0, .33]) for (const y of [-.33, 0, .33]) IN9.push([x, y]);
const spread = uv => VIS.map(s => { const [a, b] = other(s.n), c = center(s); return uv.map(([x, y]) => add(add(c, a, x), b, y)); });
const P9 = spread(IN9), P5 = spread(IN5);
// Umriss: je Außenkante vier Punkte knapp innen und knapp außen.
const RIM = [];
for (const [i, j, face] of [[1, 4, 'U'], [4, 2, 'U'], [2, 5, 'R'], [5, 3, 'R'], [3, 6, 'F'], [6, 1, 'F']]) {
  const A = CORNER7[i], B = CORNER7[j], n = FACES[face];
  const mid = add(A.map(v => v / 2), B, .5), out = add(mid, n, -1);
  for (const t of [.12, .37, .63, .88]) {
    const e = add(A.map(v => v * (1 - t)), B, t);
    const p = [0, 1, 2].map(k => n[k] ? n[k] : Math.sign(e[k]));
    RIM.push({ i: add(e, out, -.2), o: add(e, out, .13), s: stickerAt(p, n) });
  }
}
// Innenkanten zwischen den drei Flächen.
const INNER = [[1, [1, 0, 0]], [2, [0, 0, 1]], [3, [0, 1, 0]]].flatMap(([i], k) => {
  const A = CORNER7[0], B = CORNER7[i], ns = [[FACES.U, FACES.F], [FACES.U, FACES.R], [FACES.F, FACES.R]][k];
  return [.25, .75].map(t => { const e = add(A.map(v => v * (1 - t)), B, t); return [add(e, ns[1], -.2), add(e, ns[0], -.2)]; });
});

// Beim Scan sind die Farben unbekannt: Sticker sollen in sich gleichmäßig sein,
// am Umriss soll es einen Sprung geben.
function scanCost(p, cam, smp, guide) {
  const pr = projector(p, cam);
  let v = 0;
  for (const ps of P9) {
    const f = ps.map(q => smp.at(pr(q))), m = [0, 1, 2].map(k => { let s = 0; for (const c of f) s += c[k]; return s / 9; });
    for (const c of f) v += Math.min(fdist(c, m), 45);
  }
  v /= 108 * 45;
  let e = 0, i = 0;
  for (const r of RIM) e += Math.min(fdist(smp.at(pr(r.i)), smp.at(pr(r.o))), 40);
  for (const [a, b] of INNER) i += Math.min(fdist(smp.at(pr(a)), smp.at(pr(b))), 40);
  const s = Math.exp(guide[2]);
  const prior = ((p[0] - guide[0]) ** 2 + (p[1] - guide[1]) ** 2) / (s * s) * .06 + (p[2] - guide[2]) ** 2 * .5 + (p[3] ** 2 + p[4] ** 2 + p[5] ** 2) * .25;
  return v * 1.6 - e / (RIM.length * 40) * .8 - i / 240 * .2 + prior;
}

// Beim Lösen sind die Farben bekannt.
export function trackCost(p, cam, smp, state, refs) {
  if (p[3] ** 2 + p[4] ** 2 + p[5] ** 2 > .5) return 9;
  const pr = projector(p, cam);
  let v = 0, o = 0;
  for (let k = 0; k < 12; k++) { const ref = refs[state[k]]; for (const q of P5[k]) v += Math.min(fdist(smp.at(pr(q)), ref), 60); }
  for (const r of RIM) o += Math.max(0, 1 - fdist(smp.at(pr(r.o)), refs[state[r.s]]) / 30);
  return v / 3600 + o / RIM.length * .35;
}

// Einfache Zufallssuche mit schrumpfender Schrittweite.
function refine(p, cost, n, size, s0, s1, dim = 6) {
  let best = p, bc = cost(p);
  for (let i = 0; i < n; i++) {
    const s = s0 * (s1 / s0) ** (i / n), q = [...best];
    const mask = Math.random();
    for (let k = 0; k < dim; k++) if (mask < .4 || Math.random() < .4) q[k] += (Math.random() + Math.random() - 1) * s * (k < 2 ? size : k === 2 ? .5 : .8);
    const c = cost(q); if (c < bc) { bc = c; best = q; }
  }
  return { p: best, c: bc };
}

export function fitScan(cam, smp, quick = false) {
  const g = guidePose(cam), size = Math.exp(g[2]), cost = p => scanCost(p, cam, smp, g);
  const starts = [];
  for (const dx of [-.35, 0, .35]) for (const dy of [-.35, 0, .35]) for (const ds of [-.25, -.1, .06])
    starts.push(refine([g[0] + dx * size, g[1] + dy * size, g[2] + ds, 0, 0, 0], cost, quick ? 40 : 90, size, .3, .08));
  starts.sort((a, b) => a.c - b.c);
  if (quick) return starts.slice(0, 4).map(s => refine(s.p, cost, 260, size, .2, .01)).sort((a, b) => a.c - b.c)[0];
  return starts.slice(0, 10).map(s => refine(s.p, cost, 500, size, .22, .02)).sort((a, b) => a.c - b.c).slice(0, 3).map(s => refine(s.p, cost, 400, size, .08, .005)).sort((a, b) => a.c - b.c)[0];
}

// Gemessene 12 Felder gegen mögliche Stellungen halten.
// {hit}: eindeutig erkannt, {clear: true} ohne hit: Würfel gut zu sehen, passt aber zu keiner.
export function locate(rgbs, refs, cands) {
  const f = rgbs.map(c => feature(...c));
  const D = f.map(q => refs.map(ref => Math.min(fdist(q, ref), 60) / 60));
  const clear = D.every(d => Math.min(...d) < .45);
  let best = null, bc = 9;
  const costs = cands.map(c => { let s = 0; for (let i = 0; i < 12; i++) s += D[i][c.st[i]]; return s / 12; });
  costs.forEach((c, i) => { const v = c + cands[i].cost * .004; if (v < bc) { bc = v; best = i; } });
  if (costs[best] > .25) return { clear };
  const see = cands[best].st.slice(0, 12).join();
  const rival = costs.some((c, i) => c < costs[best] + .06 && cands[i].st.slice(0, 12).join() !== see);
  return { clear, hit: rival ? null : cands[best].st, cost: costs[best] };
}

export class Tracker {
  constructor(refs) { this.refs = refs; this.reset(); }
  reset() { this.pose = null; this.locked = false; this.bad = 0; this.cand = null; this.afterHits = 0; this.turned = false; }
  newStep() { this.afterHits = 0; this.turned = false; }
  // before/after: Zustand vor und nach dem angezeigten Zug
  update(cam, smp, before, after) {
    const g = guidePose(cam), size = Math.exp(g[2]);
    const cB = p => trackCost(p, cam, smp, before, this.refs), cA = p => trackCost(p, cam, smp, after, this.refs);
    const search = (cost) => {
      let best = this.cand ? refine(this.cand, cost, 60, size, .15, .04) : { c: 9 };
      for (let i = 0; i < 5; i++) {
        const s = [g[0] + (Math.random() - .5) * 1.6 * size, g[1] + (Math.random() - .5) * 1.6 * size, g[2] + (Math.random() - .6) * .6, 0, 0, 0];
        const r = refine(s, cost, 50, size, .3, .08); if (r.c < best.c) best = r;
      }
      return best;
    };
    let b, a;
    if (this.locked) { b = refine(this.pose, cB, 130, size, .12, .008); a = refine(this.pose, cA, 130, size, .12, .008); }
    else {
      this.flip = !this.flip;
      const s = search(this.flip ? cB : cA);
      b = refine(s.p, cB, 60, size, .1, .02); a = refine(s.p, cA, 60, size, .1, .02);
    }
    const w = a.c < b.c ? a : b;
    if (w.c < .3) {
      const k = this.locked ? .55 : 1;
      this.pose = this.pose && this.locked ? this.pose.map((v, i) => v + (w.p[i] - v) * k) : w.p;
      this.locked = true; this.bad = 0;
      if (a.c < b.c - .06) this.afterHits++; else if (b.c < a.c - .06) this.afterHits = 0;
      this.turned = this.afterHits >= 5;
    } else if (this.locked) { if (++this.bad > 12) { this.locked = false; this.cand = this.pose; } }
    else this.cand = w.c < .5 ? w.p : null;
    this.cost = w.c;
    return this.locked;
  }
}
