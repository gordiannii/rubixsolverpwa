// Zeichnet Würfel, Rahmen und Drehpfeil auf ein 2D-Canvas.
import { STICKERS, FACES, COLORS, quarterCW } from './cube.js';
import { stickerQuad, stickerPoints, rot, CORNER7, projector } from './vision.js';

export const SIGNAL = '#e6007e';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mulv = (A, v) => A.map(r => dot(r, v));
const path = (g, ps) => { g.beginPath(); ps.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); };

// turn: {face, angle} – angle im Uhrzeigersinn in Grad
export function drawCube(g, pr, state, turn, sel = -1) {
  const n = turn ? FACES[turn.face] : [0, 1, 0];
  const front = dot(pr.eye, n) > 0;
  for (const layer of front ? [-1, 1] : [1, -1]) {
    const A = turn && layer === 1 ? rot(n.map(v => -v * turn.angle * Math.PI / 180)) : null;
    const T = v => A ? mulv(A, v) : v;
    const eye = A ? mulv(A[0].map((_, i) => A.map(r => r[i])), pr.eye) : pr.eye;
    // Quader der Lage, schwarz
    const lo = n.map((v, i) => v ? (v * layer > 0 ? 0 : -1) : -1), hi = n.map((v) => v ? (v * layer > 0 ? 1 : 0) : 1);
    for (let ax = 0; ax < 3; ax++) for (const sd of [-1, 1]) {
      const val = sd > 0 ? hi[ax] : lo[ax];
      if ((eye[ax] - val) * sd <= 0) continue;
      const [u, w] = [0, 1, 2].filter(i => i !== ax);
      const q = [[lo[u], lo[w]], [hi[u], lo[w]], [hi[u], hi[w]], [lo[u], hi[w]]].map(([a, b]) => { const v = []; v[ax] = val; v[u] = a; v[w] = b; return pr(T(v)); });
      path(g, q); g.fillStyle = '#17181b'; g.fill(); g.lineJoin = 'round'; g.lineWidth = 1.5; g.strokeStyle = '#17181b'; g.stroke();
    }
    STICKERS.forEach((s, i) => {
      if (Math.sign(dot(s.p, n)) !== layer || dot(eye, s.n) <= 1) return;
      path(g, stickerQuad(s).map(v => pr(T(v))));
      g.fillStyle = state[i] < 0 ? '#8b8f98' : COLORS[state[i]].hex; g.fill();
      if (i === sel) { g.strokeStyle = SIGNAL; g.lineWidth = 5; g.stroke(); }
    });
  }
}

const EDGES = [[0, 1], [0, 2], [0, 3], [1, 4], [4, 2], [2, 5], [5, 3], [3, 6], [6, 1]];
export function drawFrame(g, pts, { dash = false, alpha = 1, thin = false } = {}) {
  g.save(); g.globalAlpha = alpha; g.lineCap = 'round'; if (dash) g.setLineDash([2, 10]);
  for (const [w, c] of thin ? [[2, '#fff']] : [[7, 'rgba(20,21,24,.55)'], [3.5, '#fff']]) {
    g.lineWidth = w; g.strokeStyle = c;
    for (const [a, b] of EDGES) { g.beginPath(); g.moveTo(...pts[a]); g.lineTo(...pts[b]); g.stroke(); }
  }
  g.restore();
}
export const framePoints = pr => CORNER7.map(pr);

export function drawSamples(g, pts, rgbs) {
  stickerPoints(pts, [[0, 0]]).forEach(([p], i) => {
    g.beginPath(); g.arc(p[0], p[1], 10, 0, 7); g.fillStyle = `rgb(${rgbs[i]})`; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke();
  });
}
export function drawHandles(g, pts, active) {
  pts.forEach((p, i) => {
    g.beginPath(); g.arc(p[0], p[1], i === active ? 16 : 11, 0, 7); g.fillStyle = 'rgba(255,255,255,.25)'; g.fill();
    g.lineWidth = 3; g.strokeStyle = SIGNAL; g.stroke();
  });
}

// Leuchtender Umriss der zu drehenden Lage plus gebogener Pfeil auf ihrer Fläche.
export function drawTurn(g, pr, move, t, arrowOnly = false) {
  const n = FACES[move.face], total = [90, 180, -90][move.turns - 1];
  const [u, w] = n[1] ? [[1, 0, 0], [0, 0, 1]] : n[0] ? [[0, 1, 0], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0]];
  const P = (a, b, h = 1) => [0, 1, 2].map(i => u[i] * a + w[i] * b + n[i] * h);
  g.save(); g.lineJoin = g.lineCap = 'round';
  // Umriss der Lage: die drei sichtbaren Flächen des halben Quaders
  const sideA = [P(1, -1), P(1, 1), P(1, 1, 0), P(1, -1, 0)], sideB = [P(-1, 1), P(1, 1), P(1, 1, 0), P(-1, 1, 0)];
  if (!arrowOnly) for (const [lw, c] of [[9, '#fff'], [4.5, SIGNAL]]) for (const q of [[P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], sideA, sideB]) {
    path(g, q.map(pr)); g.lineWidth = lw; g.strokeStyle = c; g.stroke();
  }
  // Pfeil: wächst in Drehrichtung
  const span = Math.sign(total) * (Math.abs(total) === 180 ? 215 : 125), head = 34 * Math.sign(total);
  const base = (() => { // Mitte des Bogens zeigt im Bild nach oben
    let best = 0, y = 1e9; for (let a = 0; a < 360; a += 15) { const q = pr(pt(a, .7))[1]; if (q < y) { y = q; best = a; } } return best;
  })();
  function pt(deg, r) { const e = [0, 1, 2].map(i => u[i] * r), q = quarterCW(e, n), a = deg * Math.PI / 180; return [0, 1, 2].map(i => e[i] * Math.cos(a) + q[i] * Math.sin(a) + n[i] * 1.03); }
  const grow = .5 + .5 * Math.min(1, t * 2), a0 = base - span / 2, a1 = a0 + (span - head) * grow;
  const out = [], inn = [];
  for (let i = 0; i <= 24; i++) { const a = a0 + (a1 - a0) * i / 24; out.push(pr(pt(a, .8))); inn.unshift(pr(pt(a, .54))); }
  const arrow = [...out, pr(pt(a1, .98)), pr(pt(a1 + head, .67)), pr(pt(a1, .36)), ...inn];
  path(g, arrow); g.lineWidth = 9; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = SIGNAL; g.fill();
  g.restore();
}
