// Würfelmodell, Farbzuordnung und optimaler Löser für den 2x2x2.
// Achsen: x = rechts (R), y = oben (U), z = vorne (F). Ein Zustand ist ein
// Array mit 24 Farbnummern (0–5, -1 = unbekannt), Reihenfolge wie STICKERS.

const key = (p, n) => p.join() + '|' + n.join();
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const FACES = {
  U: [0, 1, 0], F: [0, 0, 1], R: [1, 0, 0], D: [0, -1, 0], B: [0, 0, -1], L: [-1, 0, 0],
};
export const FACE_NAMES = Object.keys(FACES);

export const STICKERS = [];
for (const face of FACE_NAMES) {
  const n = FACES[face];
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
    const p = [x, y, z];
    if (dot(p, n) === 1) STICKERS.push({ p, n, face });
  }
}
const INDEX = new Map(STICKERS.map((s, i) => [key(s.p, s.n), i]));
// "+ 0" macht aus -0 eine 0, sonst passt der Schlüssel nicht.
export const stickerAt = (p, n) => INDEX.get(key(p.map(v => v + 0), n.map(v => v + 0)));

// Vierteldrehung im Uhrzeigersinn, von außen auf die Fläche mit Normale n gesehen.
export function quarterCW(v, n) {
  const c = cross(v, n), d = dot(v, n);
  return [0, 1, 2].map(i => c[i] + n[i] * d);
}

export function moveSource(face, turns) {
  const n = FACES[face];
  const src = STICKERS.map((_, i) => i);
  STICKERS.forEach((s, i) => {
    if (dot(s.p, n) !== 1) return;
    let p = s.p, m = s.n;
    for (let t = 0; t < turns; t++) { p = quarterCW(p, n); m = quarterCW(m, n); }
    src[stickerAt(p, m)] = i;
  });
  return src;
}

// Der hintere, untere, linke Eckstein bleibt immer liegen: U, F und R genügen,
// und genau diese drei Flächen sieht die Kamera. Umgreifen ist nie nötig.
export const MOVES = [];
for (const face of ['U', 'F', 'R']) for (const turns of [1, 2, 3])
  MOVES.push({ face, turns, name: face + ['', '', '2', "'"][turns], src: moveSource(face, turns) });

export const applyMove = (state, move) => move.src.map(i => state[i]);
export const SOLVED = STICKERS.map(s => FACE_NAMES.indexOf(s.face));
export const isSolved = st => FACE_NAMES.every((_, f) => st.slice(f * 4, f * 4 + 4).every(c => c === st[f * 4] && c >= 0));

// ---- Ecksteine ----------------------------------------------------------
const CORNERS = [];
for (const y of [1, -1]) for (const x of [1, -1]) for (const z of [1, -1]) CORNERS.push([x, y, z]);
CORNERS.sort((a, b) => (a.join() === '-1,-1,-1') - (b.join() === '-1,-1,-1')); // DBL zuletzt
const DBL = 7;
// Je Ecke drei Sticker, beginnend mit oben/unten, dann immer im gleichen Drehsinn.
const FACELETS = CORNERS.map(p => {
  const ax = [[p[0], 0, 0], [0, p[1], 0], [0, 0, p[2]]];
  const order = p[0] * p[1] * p[2] > 0 ? [1, 0, 2] : [1, 2, 0];
  return order.map(a => stickerAt(p, ax[a]));
});

const mod3 = v => ((v % 3) + 3) % 3;
const MOVE_CUBIE = MOVES.map(m => FACELETS.map(f => {
  const from = m.src[f[0]];
  const j = FACELETS.findIndex(g => g.includes(from));
  return { j, d: mod3(0 - FACELETS[j].indexOf(from)) };
}));

// Farben -> Ecksteine. Liefert {perm, ori} oder {error}. Das Farbschema wird
// aus dem Würfel selbst abgeleitet, es muss kein Standardschema sein.
export function parseState(st) {
  if (st.some(c => c < 0)) return { error: 'missing' };
  const count = Array(6).fill(0);
  st.forEach(c => count[c]++);
  if (count.some(c => c !== 4)) return { error: 'count', count };
  const opp = Array(6).fill(-1);
  const together = Array.from({ length: 6 }, () => new Set());
  const trip = FACELETS.map(f => f.map(i => st[i]));
  for (const t of trip) {
    if (new Set(t).size < 3) return { error: 'corner' };
    for (const a of t) for (const b of t) together[a].add(b);
  }
  for (let a = 0; a < 6; a++) {
    if (together[a].size !== 5) return { error: 'corner' };
    opp[a] = [0, 1, 2, 3, 4, 5].find(b => !together[a].has(b));
  }
  const c = {};
  for (const i of FACELETS[DBL]) c[STICKERS[i].face] = st[i];
  c.U = opp[c.D]; c.F = opp[c.B]; c.R = opp[c.L];
  const home = FACELETS.map(f => f.map(i => c[STICKERS[i].face]));
  const perm = [], ori = [];
  for (let i = 0; i < 8; i++) {
    let hit = null;
    for (let h = 0; h < 8 && !hit; h++) for (let o = 0; o < 3; o++)
      if ([0, 1, 2].every(k => trip[i][(k + o) % 3] === home[h][k])) { hit = [h, o]; break; }
    if (!hit) return { error: 'corner' };
    perm.push(hit[0]); ori.push(hit[1]);
  }
  if (new Set(perm).size < 8) return { error: 'corner' };
  if (ori.reduce((a, b) => a + b) % 3) return { error: 'twist' };
  return { perm: perm.slice(0, 7), ori: ori.slice(0, 7) };
}

// ---- Löser: IDA* mit zwei exakten Abstandstabellen ------------------------
const FACT = [720, 120, 24, 6, 2, 1, 1];
const rankPerm = p => {
  let r = 0;
  for (let i = 0; i < 7; i++) { let c = 0; for (let j = i + 1; j < 7; j++) if (p[j] < p[i]) c++; r += c * FACT[i]; }
  return r;
};
const unrankPerm = r => {
  const rest = [0, 1, 2, 3, 4, 5, 6];
  return FACT.map(f => { const q = Math.floor(r / f); r %= f; return rest.splice(q, 1)[0]; });
};
const rankOri = o => { let r = 0; for (let i = 0; i < 6; i++) r = r * 3 + o[i]; return r; };
const unrankOri = r => {
  const o = Array(7).fill(0); let s = 0;
  for (let i = 5; i >= 0; i--) { o[i] = r % 3; s += o[i]; r = Math.floor(r / 3); }
  o[6] = mod3(-s); return o;
};

let T = null;
function tables() {
  if (T) return T;
  const build = (size, step) => {
    const next = new Uint16Array(size * 9);
    for (let r = 0; r < size; r++) for (let m = 0; m < 9; m++) next[r * 9 + m] = step(r, m);
    const dist = new Uint8Array(size).fill(255);
    dist[0] = 0;
    for (let q = [0], d = 1; q.length; d++) {
      const nq = [];
      for (const r of q) for (let m = 0; m < 9; m++) { const t = next[r * 9 + m]; if (dist[t] === 255) { dist[t] = d; nq.push(t); } }
      q = nq;
    }
    return { next, dist };
  };
  T = {
    p: build(5040, (r, m) => { const a = unrankPerm(r); return rankPerm(MOVE_CUBIE[m].slice(0, 7).map(c => a[c.j])); }),
    o: build(729, (r, m) => { const a = unrankOri(r); return rankOri(MOVE_CUBIE[m].slice(0, 7).map(c => mod3(a[c.j] + c.d))); }),
  };
  return T;
}

// Kürzeste Lösung (höchstens 11 Züge) als Liste von MOVES.
export function solve(state) {
  const s = parseState(state);
  if (s.error) return null;
  const { p, o } = tables();
  const path = [];
  const dfs = (pr, or, left, last) => {
    if (left === 0) return pr === 0 && or === 0;
    if (p.dist[pr] > left || o.dist[or] > left) return false;
    for (let m = 0; m < 9; m++) {
      const f = (m / 3) | 0;
      if (f === last) continue;
      path.push(m);
      if (dfs(p.next[pr * 9 + m], o.next[or * 9 + m], left - 1, f)) return true;
      path.pop();
    }
    return false;
  };
  const pr = rankPerm(s.perm), or = rankOri(s.ori);
  for (let d = 0; d <= 11; d++) if (dfs(pr, or, d, -1)) return path.map(m => MOVES[m]);
  return null;
}

// ---- Farben zuordnen -------------------------------------------------------
// Merkmalsraum: Helligkeit schwach, Farbton stark und unabhängig von der Beleuchtung.
export function feature(r, g, b) {
  const s = r + g + b + 60;
  return [(r + g + b) * 0.1, (r - g) / s * 255, ((r + g) / 2 - b) / s * 255];
}
export const fdist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export const COLORS = [
  { name: 'Weiß', hex: '#f7f7f2', rgb: [225, 225, 220] },
  { name: 'Grün', hex: '#0a9f52', rgb: [30, 155, 80] },
  { name: 'Rot', hex: '#d3202f', rgb: [195, 35, 40] },
  { name: 'Gelb', hex: '#ffd21a', rgb: [230, 205, 45] },
  { name: 'Blau', hex: '#1659c7', rgb: [25, 80, 180] },
  { name: 'Orange', hex: '#ff7a14', rgb: [235, 115, 35] },
];

function permutations(a) {
  return a.length < 2 ? [a] : a.flatMap((v, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [v, ...r]));
}

// ---- Farbzuordnung über den ganzen Würfel -----------------------------------------
// Statt jedes Feld einzeln zu beurteilen, wird der echte Würfel gesucht, der am besten zu allen
// Messwerten passt. Jede Seite darf dabei eigene Helligkeit und Farbstich haben (Kamera-Automatik).
const logc = ([r, g, b]) => { const [x, y, z] = [r, g, b].map(v => Math.log(v + 14)); return [(x + y + z) / 3, x - y, (x + y) / 2 - z]; };
const SD = [.3, .16, .2], GAIN = [.5, .16, .2], DRIFT = [.35, .35, .4]; // Streuung: Messung, je Seite, Farbton der Aufkleber
const PLOG = [[225, 225, 220], [30, 155, 80], [185, 36, 38], [225, 200, 40], [22, 75, 170], [240, 100, 38]].map(logc);
// Farbschemata: Gegenfarben und Drehsinn. Das übliche zuerst, andere nur bei klarem Vorteil.
const SCHEMES = (() => {
  const std = { U: 0, F: 1, R: 2, D: 3, B: 4, L: 5 }, out = [], seen = new Set();
  for (const p of [[0, 1, 2, 3, 4, 5], ...permutations([0, 1, 2, 3, 4, 5])]) {
    const c = Object.fromEntries(FACE_NAMES.map((f, i) => [f, p[i]]));
    const pieces = FACELETS.map(f => f.map(i => c[STICKERS[i].face]));
    const id = pieces.map(q => { const m = q.indexOf(Math.min(...q)); return [q[m], q[(m + 1) % 3], q[(m + 2) % 3]].join(''); }).sort().join();
    if (!seen.has(id)) { seen.add(id); out.push({ pieces, extra: out.length ? 14 : 0 }); }
  }
  return out;
})();
// Billigster lösbarer Würfel zu einer Kostentabelle C[Feld][Farbe]
function bestCube(C, schemes = SCHEMES, limit = Infinity) {
  let top = null;
  for (const sc of schemes) {
    if (top && sc.extra >= top.cost) continue;
    const V = FACELETS.map(f => sc.pieces.map(q => [0, 1, 2].map(o => C[f[0]][q[o]] + C[f[1]][q[(o + 1) % 3]] + C[f[2]][q[(o + 2) % 3]])));
    const D = new Float64Array(256 * 3).fill(Infinity), from = new Int16Array(256 * 3); D[0] = sc.extra;
    for (let m = 0; m < 255; m++) {
      let pos = 0; for (let b = m; b; b &= b - 1) pos++;
      for (let t = 0; t < 3; t++) { const d = D[m * 3 + t]; if (d >= limit) continue;
        for (let q = 0; q < 8; q++) if (!(m >> q & 1)) for (let o = 0; o < 3; o++) { const k = (m | 1 << q) * 3 + (t + o) % 3, v = d + V[pos][q][o]; if (v < D[k]) { D[k] = v; from[k] = q * 3 + o; } }
      }
    }
    if (D[765] < (top?.cost ?? limit)) {
      const st = Array(24); let m = 255, t = 0;
      for (let pos = 7; pos >= 0; pos--) { const x = from[m * 3 + t], q = (x / 3) | 0, o = x % 3; FACELETS[pos].forEach((i, k) => { st[i] = sc.pieces[q][(o + k) % 3]; }); m &= ~(1 << q); t = (t + 3 - o) % 3; }
      top = { cost: D[765], st, sc };
    }
  }
  return top;
}

// rgbs: 24 Messwerte, je 4 pro Seite, null = nicht gesehen. layouts: mögliche Zuordnungen
// Messwert -> Feld. margin: Abstand zum nächstbesten Würfel, doubt: Felder, die auch anders sein könnten.
// fast: nur das übliche Farbschema, für die laufende Anzeige.
export function classify(rgbs, layouts, fast = false) {
  const use = fast ? [SCHEMES[0]] : SCHEMES;
  const X = rgbs.map(c => c && logc(c)), sq = v => v * v, idx = [...X.keys()].filter(i => X[i]);
  const table = (lay, cen, gain) => {
    const C = Array.from({ length: 24 }, () => Array(6).fill(0));
    for (const i of idx) for (let c = 0; c < 6; c++) { let d = 0; for (let k = 0; k < 3; k++) d += sq((X[i][k] - gain[i >> 2][k] - cen[c][k]) / SD[k]); C[lay[i]][c] = Math.min(d, 60); }
    return C;
  };
  let best = null;
  // Verschiedene Startannahmen für das Licht, denn davon hängt ab, wo die Suche landet
  const mean = [0, 1, 2].map(k => idx.reduce((s, i) => s + X[i][k], 0) / idx.length), pm = [0, 1, 2].map(k => PLOG.reduce((s, c) => s + c[k], 0) / 6);
  for (const lay of layouts) for (const tint of fast ? [0, 1] : [0, .5, 1]) for (const own of [0, 1]) {
    let cen = PLOG.map(c => c.map((v, k) => v + (mean[k] - pm[k]) * (k ? tint : 1))), gain = Array.from({ length: 6 }, () => [0, 0, 0]), last = '', r;
    if (own) for (let f = 0; f < 6; f++) { const m = idx.filter(i => i >> 2 === f); if (m.length) gain[f][0] = (m.reduce((s, i) => s + X[i][0], 0) / m.length - mean[0]) * .7; }
    const shift = [0, 0, 0];
    for (let it = 0; it < 14; it++) {
      r = bestCube(table(lay, cen, gain), use); const id = r.st.join(); if (id === last) break; last = id;
      for (let rep = 0; rep < 6; rep++) for (let k = 0; k < 3; k++) {
        const w = 1 / sq(SD[k]);
        shift[k] = cen.reduce((s, c, j) => s + c[k] - PLOG[j][k], 0) / 6; // gemeinsames Licht kostet nichts
        for (let c = 0; c < 6; c++) { const m = idx.filter(i => r.st[lay[i]] === c), p = 1 / sq(DRIFT[k]); cen[c][k] = (m.reduce((s, i) => s + X[i][k] - gain[i >> 2][k], 0) * w + (PLOG[c][k] + shift[k]) * p) / (m.length * w + p); }
        for (let f = 0; f < 6; f++) { const m = idx.filter(i => i >> 2 === f), p = 1 / sq(GAIN[k]); gain[f][k] = m.reduce((s, i) => s + X[i][k] - cen[r.st[lay[i]]][k], 0) * w / (m.length * w + p); }
      }
    }
    const C = table(lay, cen, gain); let cost = r.sc.extra + r.st.reduce((s, c, j) => s + C[j][c], 0);
    for (let k = 0; k < 3; k++) { for (const v of gain) cost += sq(v[k] / GAIN[k]); cen.forEach((c, j) => { cost += sq((c[k] - PLOG[j][k] - shift[k]) / DRIFT[k]); }); cost += k ? sq(shift[k] / .5) : 0; }
    if (!best || cost < best.cost - 1e-6) best = { cost, st: r.st, C, lay, near: best && best.st.join() !== r.st.join() ? best.cost - cost : Infinity };
    else if (best.st.join() !== r.st.join()) best.near = Math.min(best.near, cost - best.cost);
  }
  const base = bestCube(best.C, use), doubt = []; let margin = best.near;
  const few = [...new Set([base.sc, SCHEMES[0]])];
  for (let i = 0; i < 24; i++) {
    const C = best.C.map((v, j) => j === i ? v.map((q, c) => c === best.st[i] ? 1e6 : q) : v), alt = bestCube(C, few), d = alt ? alt.cost - base.cost : Infinity;
    const odd = best.C[i][best.st[i]] > 32; // passt zu keiner Farbe richtig, z. B. Finger oder Spiegelung
    margin = Math.min(margin, odd ? 0 : d); if (d < SURE || odd) doubt.push(i);
  }
  return { state: best.st, cost: best.cost, valid: true, sure: margin >= SURE && best.cost < 70, // hohe Kosten: Messungen widersprechen sich
     margin, doubt, roll: layouts.indexOf(best.lay) };
}
const SURE = 9;
