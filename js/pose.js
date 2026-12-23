// Lage des Würfels aus den gefundenen Feldern: Startlage aus einer 2x2-Seite, dann Ausgleich
// über Mitte und Verzerrung aller sichtbaren Felder.
import { STICKERS, fdist, feature } from './cube.js';
import { projectR, rot, mul, tr, add, other, center } from './vision.js';
import { findPatches, findFaces, FILL } from './detect.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const CELL = STICKERS.map(s => { const [a, b] = other(s.n), c = center(s); return { c, n: s.n, pa: add(c, a, .25), ma: add(c, a, -.25), pb: add(c, b, .25), mb: add(c, b, -.25),
  // Punkte auf der Feldkante; die gerundete Ecke zur Seitenmitte hin bleibt aus
  rim: [[1, 0], [-1, 0], [0, 1], [0, -1]].flatMap(([x, y]) => { const ia = -Math.sign(dot(s.p, a)), ib = -Math.sign(dot(s.p, b)), H = FILL / 2; return [-.3, .1].map(t => { const u = x ? x * H : ia * t, v = y ? y * H : ib * t; return add(add(c, a, u), b, v); }); }) }; });
export const angle = (A, B) => Math.acos(Math.max(-1, Math.min(1, (mul(A, tr(B)).reduce((s, r, i) => s + r[i], 0) - 1) / 2)));

// Die 24 Drehungen, die einen Würfel auf sich selbst abbilden, samt Umsortierung der Felder
export const SYM = (() => {
  const Q = [rot([0, Math.PI / 2, 0]), rot([Math.PI / 2, 0, 0])].map(m => m.map(r => r.map(Math.round))), out = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]]], seen = new Set([out[0].join()]);
  for (const a of out) for (const q of Q) { const m = mul(a, q).map(r => r.map(v => v + 0)); if (!seen.has(m.join())) { seen.add(m.join()); out.push(m); } }
  const near = c => CELL.findIndex(k => Math.hypot(...add(k.c, c, -1)) < .1);
  return out.map(S => ({ S, map: CELL.map(k => near(tr(S).map(r => dot(r, k.c)))) })); // Feld i der alten Lage ist Feld map[i] der neuen
})();

function cellIn(pr, k) { // Mitte, Kovarianz und Blickwinkel eines Felds im Bild
  const v = add(pr.eye, k.c, -1), face = dot(v, k.n) / Math.hypot(...v); if (face < .12) return null;
  const c = pr(k.c), a = pr(k.pa), b = pr(k.ma), e = pr(k.pb), f = pr(k.mb), U = [(a[0] - b[0]) * 2, (a[1] - b[1]) * 2], V = [(e[0] - f[0]) * 2, (e[1] - f[1]) * 2], m = FILL * FILL / 12;
  return { x: c[0], y: c[1], xx: m * (U[0] ** 2 + V[0] ** 2), xy: m * (U[0] * U[1] + V[0] * V[1]), yy: m * (U[1] ** 2 + V[1] ** 2), face };
}
const skew = (q, m) => (Math.abs(q.xx - m.xx) + 2 * Math.abs(q.xy - m.xy) + Math.abs(q.yy - m.yy)) / (m.xx + m.yy);

const edgeDist = (E, x, y) => {
  const X = Math.min(E.w - 1.01, Math.max(0, x * E.k - .5)), Y = Math.min(E.h - 1.01, Math.max(0, y * E.k - .5)), i = X | 0, j = Y | 0, u = X - i, v = Y - j, o = j * E.w + i;
  return ((E.D[o] * (1 - u) + E.D[o + 1] * u) * (1 - v) + (E.D[o + E.w] * (1 - u) + E.D[o + E.w + 1] * u) * v) / E.k;
};
function assign(h, cam, patches) {
  const pr = projectR(h.p, h.R, cam), out = [], used = new Set(); let miss = 0, err = 0, sup = 0, vis = 0; const cells = [];
  CELL.forEach((k, i) => {
    const m = cellIn(pr, k); if (!m) return;
    if (m.x < 0 || m.y < 0 || m.x > cam.w || m.y > cam.h) return; // außerhalb des Bilds zählt nicht
    cells.push(i);
    const size = Math.sqrt((m.xx + m.yy) * 6), area = 12 * Math.sqrt(Math.max(1e-6, m.xx * m.yy - m.xy ** 2)); let b = -1, bd = .36;
    patches.forEach((q, j) => {
      if (used.has(j)) return;
      const d = Math.hypot(q.x - m.x, q.y - m.y) / size;
      if (d < bd && (q.weak ? q.area > area * .4 && q.area < area * 1.25 : d < .32 && skew(q, m) < .8)) { bd = d; b = j; }
    });
    // Anteil der Feldkante, der im Bild wirklich auf einer Kante liegt
    let on = 0; for (const e of k.rim) { const p = pr(e); if (edgeDist(patches.edge, p[0], p[1]) < size * .06 + 1) on++; } on /= 8;
    const wt = Math.min(1, m.face * 2); vis += wt; sup += on * wt;
    if (b >= 0) { used.add(b); const q = patches[b]; out.push({ i, q, on }); if (!q.weak) err += bd + skew(q, m) * .4; else err += .12; } else if (m.face > .3) miss++;
  });
  return { pairs: out, cells, miss, err: out.length ? err / out.length : 9, edge: vis ? sup / vis : 0, sup };
}
function solve6(A) {
  for (let i = 0; i < 6; i++) {
    let p = i; for (let j = i + 1; j < 6; j++) if (Math.abs(A[j][i]) > Math.abs(A[p][i])) p = j;
    [A[i], A[p]] = [A[p], A[i]]; if (Math.abs(A[i][i]) < 1e-9) return null;
    for (let j = 0; j < 6; j++) if (j !== i) { const k = A[j][i] / A[i][i]; for (let c = i; c < 7; c++) A[j][c] -= k * A[i][c]; }
  }
  return A.map((r, i) => r[6] / r[i]);
}
function gauss(h, cam, pairs, iters, cells, E) {
  const res = a => {
    const pr = projectR(a.p, a.R, cam), out = [];
    for (const { i, q } of pairs) {
      const m = cellIn(pr, CELL[i]); if (!m) { out.push(.5, .5, 0, 0, 0); continue; }
      if (q.weak) { const s = Math.sqrt((m.xx + m.yy) * 6); out.push((m.x - q.x) / s * .4, (m.y - q.y) / s * .4, 0, 0, 0); continue; }
      const t = q.xx + q.yy, s = Math.sqrt(t * 6); out.push((m.x - q.x) / s * 2, (m.y - q.y) / s * 2, (m.xx - q.xx) / t * .5, (m.xy - q.xy) / t * .7, (m.yy - q.yy) / t * .5);
    }
    if (cells) { const s = Math.exp(a.p[2]); for (const i of cells) for (const e of CELL[i].rim) { const p = pr(e); out.push(Math.min(.6, edgeDist(E, p[0], p[1]) / s) * 1.6); } }
    return out;
  };
  const move = d => { const s = Math.exp(h.p[2]); return { p: [h.p[0] + d[0] * s, h.p[1] + d[1] * s, h.p[2] + d[2]], R: mul(rot([d[3], d[4], d[5]]), h.R) }; };
  const cost = r => r.reduce((s, v) => s + Math.log(1 + (v / .25) ** 2), 0);
  let r0 = res(h), c0 = cost(r0), lam = .001;
  for (let it = 0; it < iters; it++) {
    const J = []; for (let k = 0; k < 6; k++) { const d = [0, 0, 0, 0, 0, 0]; d[k] = .003; const a = res(move(d)); J.push(a.map((v, n) => (v - r0[n]) / .003)); }
    const A = J.map((a, i) => { const row = J.map(b => a.reduce((s, v, n) => s + v * b[n] / (1 + (r0[n] / .25) ** 2), 0)); row[i] = row[i] * (1 + lam) + 1e-4; row.push(-a.reduce((s, v, n) => s + v * r0[n] / (1 + (r0[n] / .25) ** 2), 0)); return row; });
    const d = solve6(A); if (!d) break;
    const l = Math.hypot(...d), t = move(d.map(v => v * Math.min(1, .4 / l))), r = res(t), c = cost(r);
    if (c < c0) { h = t; r0 = r; c0 = c; lam *= .2; if (l < .001) break; } else { lam = Math.max(lam, .001) * 10; if (lam > 1e4) break; }
  }
  return h;
}
function fit(h, cam, patches) {
  let a = assign(h, cam, patches);
  for (let i = 0; i < 2 && a.pairs.length >= 3; i++) { h = gauss(h, cam, a.pairs, 5); a = assign(h, cam, patches); }
  for (let i = 0; i < 2 && a.pairs.length >= 2; i++) { const g = gauss(h, cam, a.pairs, 5, a.cells, patches.edge), b = assign(g, cam, patches); if (b.sup + b.pairs.length < a.sup + a.pairs.length - .3) break; h = g; a = b; }
  return { ...h, ...a, score: a.pairs.length * .6 + a.sup * .8 - a.miss * .5 - a.err * 3 };
}
// Beide möglichen Kippungen einer Seite aus ihrem Raster (Näherung ohne Perspektive)
function fromFace([a, b, d, c]) {
  const U = [(b.x - a.x + d.x - c.x) / 2, -(b.y - a.y + d.y - c.y) / 2], V = [(a.x - c.x + b.x - d.x) / 2, -(a.y - c.y + b.y - d.y) / 2];
  const p = U[0] ** 2 + U[1] ** 2, r = V[0] ** 2 + V[1] ** 2, q = U[0] * V[0] + U[1] * V[1], s = Math.sqrt((p + r + Math.hypot(p - r, 2 * q)) / 2);
  const zu = Math.sqrt(Math.max(0, 1 - p / s / s)), zv = Math.sqrt(Math.max(0, 1 - r / s / s)) * (q > 0 ? -1 : 1), mx = (a.x + b.x + c.x + d.x) / 4, my = (a.y + b.y + c.y + d.y) / 4;
  return [1, -1].map(g => {
    const x = [U[0] / s, U[1] / s, g * zu], y0 = [V[0] / s, V[1] / s, g * zv], n = [x[1] * y0[2] - x[2] * y0[1], x[2] * y0[0] - x[0] * y0[2], x[0] * y0[1] - x[1] * y0[0]], l = Math.hypot(...n), z = n.map(v => v / l), k = dot(y0, x), y1 = add(y0, x, -k), ly = Math.hypot(...y1), y = y1.map(v => v / ly);
    return { p: [mx - z[0] * s, my + z[1] * s, Math.log(s)], R: [0, 1, 2].map(i => [x[i], y[i], z[i]]) };
  });
}

// Beste Lage im Bild. Welche Seite welche ist, bleibt offen (24 gleichwertige Haltungen).
export function findCube(cam, smp, prev) {
  const patches = findPatches(smp), hyps = [];
  if (prev) hyps.push(prev);
  for (const f of findFaces(patches)) hyps.push(...fromFace(f.quad));
  let best = null;
  for (const h of hyps) { const r = fit(h, cam, patches); const near = h === prev; if (r.pairs.length >= (near ? 3 : 4) && r.edge > (near || r.pairs.length > 5 ? .45 : .55) && r.err < .3 && (!best || r.score > best.score)) best = r; }
  return { patches, cube: best && best.score > 1.5 ? best : null };
}
// Dieselbe Lage, andere Benennung der Seiten
export const relabel = (c, k) => ({ ...c, R: mul(c.R, SYM[k].S), pairs: c.pairs.map(({ i, q, on }) => ({ i: SYM[k].map[i], q, on })) });
export const nearestSym = (R, to) => { let b = 0, bd = 9; SYM.forEach(({ S }, k) => { const d = angle(mul(R, S), to); if (d < bd) { bd = d; b = k; } }); return [b, bd]; };
export { fdist, feature };
