// Live-Scan: Das Würfelmodell rastet an den schwarzen Kanten ein und folgt dem Würfel,
// während man ihn dreht. Farben zählen erst, wenn eine Seite gerade zur Kamera zeigt.
import { STICKERS, FACES, FACE_NAMES, fdist } from './cube.js';
import { projectR, rot, mul, add, other, center, homography, GRID7, median } from './vision.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const FACE = FACE_NAMES.map((name, f) => {
  const n = FACES[name], [a, b] = other(n), P = (x, y) => add(add(n, a, x), b, y);
  const lines = [];
  for (const t of [-.8, -.5, -.2, .2, .5, .8]) lines.push(P(0, t), P(t, 0));
  for (const t of [-.75, -.4, .4, .75]) lines.push(P(.965, t), P(-.965, t), P(t, .965), P(t, -.965));
  const st = STICKERS.slice(f * 4, f * 4 + 4).map(s => { const c = center(s); return [[0, 0], [-.27, -.27], [.27, -.27], [.27, .27], [-.27, .27]].map(([x, y]) => add(add(c, a, x), b, y)); });
  // Drehung, die diese Seite gerade zur Kamera stellt
  const up = Math.abs(n[1]) ? [0, 0, -n[1]] : [0, 1, 0], right = [up[1] * n[2] - up[2] * n[1], up[2] * n[0] - up[0] * n[2], up[0] * n[1] - up[1] * n[0]];
  const fit = [];
  for (let t = -.9; t < .95; t += .2) fit.push(P(0, t), P(t, 0), P(.965, t), P(-.965, t), P(t, .965), P(t, -.965));
  return { n, st, lines, fit, front: [right, up, n], corners: [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], uv: STICKERS.slice(f * 4, f * 4 + 4).map(s => [(dot(s.p, a) / 2 + 1) / 2, (dot(s.p, b) / 2 + 1) / 2]) };
});
const facing = (pr, n) => { const v = add(pr.eye, n, -1); return dot(v, n) / Math.hypot(...v); };

// Mittelwert ohne die schlechtesten 25 %: Finger verdecken fast immer etwas.
const trimmed = a => { a.sort(); const n = Math.round(a.length * .75); let s = 0; for (let i = 0; i < n; i++) s += a[i]; return s / n; };

// Um die Mitte der vordersten Seite drehen statt um die Würfelmitte: die Seite bleibt im Bild liegen.
const nose = R => { let b = null; for (const F of FACE) { const v = R.map(x => dot(x, F.n)); if (!b || v[2] > b[2]) b = v; } return b; };
function swing(q, d) {
  const a = nose(q.R), D = rot(d), b = D.map(x => dot(x, a)), s = Math.exp(q.p[2]);
  return { p: [q.p[0] + (a[0] - b[0]) * s, q.p[1] - (a[1] - b[1]) * s, q.p[2]], R: mul(D, q.R) };
}
// Kippung spiegeln: links gekippt sieht fast aus wie rechts gekippt
function mirror(q) { const a = nose(q.R), l = Math.hypot(a[0], a[1]); if (l < .05) return q; const t = 2 * Math.atan2(l, a[2]); return swing(q, [a[1] / l * t, -a[0] / l * t, 0]); }

export class LiveScan {
  constructor() {
    this.V = new Float32Array(20); this.L = new Float32Array(28);
    this.known = Array(24).fill(null);          // Farbmerkmal je Feld, sobald gesehen
    this.quality = Array(6).fill(0);            // wie gerade die Seite dabei stand
    this.hits = Array(6).fill(0); this.shots = Array(6).fill(null);
    this.locked = false; this.good = 0; this.bad = 0; this.pose = null; this.vel = null; this.cand = null;
  }
  get done() { return this.hits.every(h => h >= 4); }
  sideDone(f) { return this.hits[f] >= 4; }

  faceCost(f, pr, smp) {
    const F = FACE[f]; let light = 0; const V = this.V, L = this.L; let nv = 0, nl = 0;
    for (let i = 0; i < 4; i++) {
      const c = F.st[i].map(q => { const p = pr(q), rgb = smp.rgb(p[0], p[1]); const m = Math.max(...rgb); light += m; return smp.feat(rgb); });
      const k = this.known[f * 4 + i];
      if (k) for (const q of c) V[nv++] = Math.min(fdist(q, k), 60) / 60;
      else { const a = [0, 1, 2].map(j => (c[0][j] + c[1][j] + c[2][j] + c[3][j] + c[4][j]) / 5); for (const q of c) V[nv++] = Math.min(fdist(q, a), 40) / 40; }
    }
    light /= 20;
    for (const q of F.lines) {
      const p = pr(q), k = smp.index(p[0], p[1]);
      const hard = Math.min(1, Math.max(0, (smp.d0[k] - .38 * light) / (.35 * light + 1)));
      L[nl++] = this.wide ? Math.min(1, smp.dt[k] / this.reach) : hard;
    }
    const v = trimmed(V), l = trimmed(L);
    return { v: v + (light < 70 ? .5 : 0), l };
  }
  cost(q, cam, smp) {
    const pr = projectR(q.p, q.R, cam), s = Math.exp(q.p[2]); let c = 0, w = 0; this.reach = s * smp.k * .3;
    for (let f = 0; f < 6; f++) {
      const k = facing(pr, FACE[f].n); if (k < .2) continue;
      const r = this.faceCost(f, pr, smp); c += k * (r.v * .6 + r.l * .6); w += k;
    }
    const m = Math.min(cam.w, cam.h);
    if (s < m * .11 || s > m * .5) c += w;
    return c / w;
  }
  refine(q, cam, smp, n, s0, s1, wide = false) {
    this.wide = wide; let best = q, bc = this.cost(q, cam, smp); const size = Math.exp(q.p[2]);
    for (let i = 0; i < n; i++) {
      const s = s0 * (s1 / s0) ** (i / n), g = () => (Math.random() + Math.random() - 1) * s, all = Math.random();
      const on = () => all < .35 || Math.random() < .4;
      const p = [best.p[0] + (on() ? g() * size : 0), best.p[1] + (on() ? g() * size : 0), best.p[2] + (on() ? g() * .5 : 0)];
      let h = { p, R: best.R };
      if (Math.random() < .75) { const d = [on() ? g() * 1.2 : 0, on() ? g() * 1.2 : 0, on() ? g() * .8 : 0]; h = Math.random() < .5 ? swing(h, d) : { p, R: mul(rot(d), h.R) }; }
      const c = this.cost(h, cam, smp); if (c < bc) { bc = c; best = h; }
    }
    this.wide = false; return { ...best, c: bc };
  }
  // Gauß-Newton: schwarze Modelllinien auf die schwarzen Kanten im Bild ziehen,
  // Feldmitten sollen von Kanten wegbleiben. Entfernte Punkte (Finger) zählen kaum.
  snap(q, cam, smp, iters, wide = 1.4) {
    let soft = wide;
    const move = (a, d) => { const m = swing(a, [d[3], d[4], d[5]]), s = Math.exp(a.p[2]); return { p: [m.p[0] + d[0] * s, m.p[1] + d[1] * s, m.p[2] + d[2]], R: m.R }; };
    let lam = 1e-2;
    const resid = (a, vis) => {
      const pr = projectR(a.p, a.R, cam), unit = Math.exp(a.p[2]) * smp.k * .1, out = [];
      for (const [f, w] of vis) {
        for (const l of FACE[f].fit) { const p = pr(l); out.push(w * Math.min(4, smp.dist(p[0], p[1]) / unit)); }
        for (const s of FACE[f].st) { const p = pr(s[0]); out.push(w * 1.2 * Math.max(0, 3.2 * w - smp.dist(p[0], p[1]) / unit)); }
      }
      return out;
    };
    const cost = v => v.reduce((s, x) => s + soft * soft * Math.log(1 + (x / soft) ** 2), 0);
    for (let it = 0; it < iters; it++) {
      soft = wide * (.18 / wide) ** Math.min(1, it / (iters - 3)); // erst grob, dann streng
      const pr = projectR(q.p, q.R, cam), vis = [];
      for (let f = 0; f < 6; f++) { const k = facing(pr, FACE[f].n); if (k > .2) vis.push([f, Math.sqrt(k)]); }
      if (!vis.length) break;
      const r0 = resid(q, vis), c0 = cost(r0), J = [], eps = .015;
      for (let k = 0; k < 6; k++) { const d = [0, 0, 0, 0, 0, 0]; d[k] = eps; const a = resid(move(q, d), vis); d[k] = -eps; const b = resid(move(q, d), vis); J.push(a.map((v, i) => (v - b[i]) / (2 * eps))); }
      const A = J.map(() => Array(7).fill(0)), W = r0.map(v => 1 / (1 + (v / soft) ** 2));
      for (let i = 0; i < 6; i++) { for (let j = 0; j < 6; j++) for (let n = 0; n < r0.length; n++) A[i][j] += J[i][n] * J[j][n] * W[n]; for (let n = 0; n < r0.length; n++) A[i][6] -= J[i][n] * r0[n] * W[n]; }
      const d = solve6(A.map((r, i) => r.map((v, j) => i === j ? v * (1 + lam) + .02 * r0.length : v)));
      const len = Math.hypot(...d), cut = Math.min(1, .35 / (len || 1)), n = move(q, d.map(v => v * cut));
      if (cost(resid(n, vis)) < c0) { q = n; lam *= .3; if (len < .003 && it > iters - 3) break; } else lam = Math.min(1e3, lam * 8);
    }
    return q;
  }
  settle(q, cam, smp, iters = 8) { return this.refine(this.snap(q, cam, smp, iters), cam, smp, 25, .02, .006); }
  search(cam, smp) {
    const m = Math.min(cam.w, cam.h), any = this.hits.some(h => h);
    let best = this.cand ? this.settle(this.cand, cam, smp, 8) : { c: 9 };
    const list = [], seen = any ? FACE.map((_, f) => f).filter(f => this.hits[f]) : [1];
    for (let i = 0; i < 5; i++) {
      const f = seen[Math.random() * seen.length | 0], k = any ? Math.random() * 4 | 0 : 0, r = () => Math.random() - .5;
      const near = this.pose && i < 2;
      const R = near ? mul(rot([r() * .8, r() * .8, r() * .8]), this.pose.R) : mul(rot([r() * .7, r() * .7, k * Math.PI / 2 + r() * .4]), FACE[f].front);
      const p = [cam.w / 2 + r() * m * .4, cam.h / 2 + r() * m * .4, Math.log(m * (.17 + Math.random() * .15))];
      const q = this.settle({ p: near ? this.pose.p : p, R }, cam, smp, 9); if (q.c < best.c) best = q;
    }
    if (best.c < .4) { const q = this.settle(mirror(best), cam, smp, 8); if (q.c < best.c) best = q; }
    this.cand = best.c < .5 ? best : null; return best;
  }
  // grab(corners): liefert ein Foto der Seite für die spätere Kontrolle
  update(cam, smp, grab) {
    let q;
    if (this.locked) {
      const v = this.vel, guess = v ? { p: this.pose.p.map((x, i) => x + v.p[i]), R: mul(v.R, this.pose.R) } : this.pose;
      const best = (l, it) => l.map(h => this.settle(h, cam, smp, it)).reduce((a, b) => (b.c < a.c ? b : a));
      q = best([guess], 7);
      if (q.c > .11) { const b = best(v ? [this.pose, mirror(q)] : [mirror(q)], 8); if (b.c < q.c - .005) q = b; }
      if (q.c > .15) { // festgefahren: Kippungen ringsum probieren
        const t = .25 + Math.random() * .3, a0 = Math.random() * 1.6;
        const b = best([mirror(this.pose), ...[0, 1, 2, 3].map(i => swing(i % 2 ? q : this.pose, [Math.cos(a0 + i * Math.PI / 2) * t, Math.sin(a0 + i * Math.PI / 2) * t, 0]))], 9); if (b.c < q.c - .005) q = b;
      }
    } else q = this.search(cam, smp);
    this.last = q.c;
    if (q.c < (this.locked ? .26 : .16)) {
      if (this.locked) this.vel = { p: q.p.map((x, i) => (x - this.pose.p[i]) * .6), R: rot(axis(mul(q.R, T(this.pose.R))).map(x => x * .6)) };
      this.pose = q; this.bad = 0; this.good++;
      if (!this.locked && this.good >= 3) { this.locked = true; this.vel = null; }
    } else { this.good = 0; this.vel = null; if (this.locked && ++this.bad > 8) { this.locked = false; this.cand = null; } }
    if (this.locked && this.good >= 3 && q.c < .14) this.learn(cam, smp, grab);
    return this.locked;
  }
  learn(cam, smp, grab) {
    const pr = projectR(this.pose.p, this.pose.R, cam);
    this.front = -1;
    for (let f = 0; f < 6; f++) {
      const k = facing(pr, FACE[f].n); if (k < .5) continue;
      if (k > .75) this.front = f;
      const r = this.faceCost(f, pr, smp); if (r.l > .25 || r.v > .22) continue;
      const straight = k > .88;
      if (straight) this.hits[f]++;
      if (k < this.quality[f] + .01 && this.known[f * 4]) continue;
      const pts = FACE[f].corners.map(pr), H = homography(pts), rgb = FACE[f].uv.map(([u, v]) => { const c = GRID7.map(([a, b]) => smp.rgb(...H(u + a / 2, v + b / 2))); return [0, 1, 2].map(i => median(c.map(x => x[i]))); });
      this.quality[f] = k; rgb.forEach((c, i) => { this.known[f * 4 + i] = smp.feat(c); });
      this.shots[f] = { rgb, pts, ...(straight && grab ? grab() : {}) };
    }
  }
}
const T = A => [0, 1, 2].map(i => [A[0][i], A[1][i], A[2][i]]);
function axis(R) { const a = Math.acos(Math.max(-1, Math.min(1, (R[0][0] + R[1][1] + R[2][2] - 1) / 2))); if (a < 1e-6) return [0, 0, 0]; const k = a / (2 * Math.sin(a)); return [(R[2][1] - R[1][2]) * k, (R[0][2] - R[2][0]) * k, (R[1][0] - R[0][1]) * k]; }
function solve6(A) {
  for (let i = 0; i < 6; i++) {
    let p = i; for (let j = i + 1; j < 6; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
    [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-9) return [0, 0, 0, 0, 0, 0];
    for (let j = 0; j < 6; j++) if (j !== i) { const k = A[j][i] / A[i][i]; for (let c = i; c < 7; c++) A[j][c] -= k * A[i][c]; }
  }
  return A.map((r, i) => r[6] / r[i]);
}
