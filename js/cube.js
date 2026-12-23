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

function moveSource(face, turns) {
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

// Alle 24 Arten, denselben Würfel zu halten.
const TURNS_ALL = (() => {
  const by = face => STICKERS.map(s => stickerAt(quarterCW(s.p, FACES[face]), quarterCW(s.n, FACES[face]))).reduce((src, to, from) => { src[to] = from; return src; }, []);
  const gen = [by('U'), by('R')], all = [STICKERS.map((_, i) => i)], seen = new Set([all[0].join()]);
  for (const a of all) for (const q of gen) { const n = q.map(i => a[i]); if (!seen.has(n.join())) { seen.add(n.join()); all.push(n); } }
  return all;
})();

// Welche Stellungen könnte der Würfel gerade haben? Zuerst die erwarteten, dann alle auf dem
// Lösungsweg, dann mit genau einer falschen Drehung – jeweils in jeder Haltung.
export function candidates(states, step) {
  const out = [], seen = new Set();
  const push = (st, cost) => TURNS_ALL.forEach((t, i) => { const v = t.map(k => st[k]), id = v.join(); if (!seen.has(id)) { seen.add(id); out.push({ st: v, cost: cost + (i ? 1 : 0) }); } });
  push(states[step], 0); if (states[step + 1]) push(states[step + 1], 0);
  states.forEach(s => push(s, 2));
  for (const s of states.slice(Math.max(0, step - 1), step + 2)) for (const m of MOVES) push(applyMove(s, m), 3);
  return out;
}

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
const PROTO = COLORS.map(c => feature(...c.rgb));

function permutations(a) {
  return a.length < 2 ? [a] : a.flatMap((v, i) => permutations([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [v, ...r]));
}

// Messwerte in 6 Gruppen zu höchstens 4 teilen (genau 4, wenn alle 24 Felder gemessen sind).
function cluster(feats, seeds) {
  const N = feats.length; let cen = seeds.map(s => [...s]), lab;
  const cost = (i, c) => fdist(feats[i], cen[c]) ** 2;
  for (let it = 0; it < 12; it++) {
    const pairs = [];
    feats.forEach((_, i) => cen.forEach((_, c) => pairs.push([cost(i, c), i, c])));
    pairs.sort((a, b) => a[0] - b[0]);
    const n = Array(6).fill(0), l = Array(N).fill(-1);
    for (const [, i, c] of pairs) if (l[i] < 0 && n[c] < 4) { l[i] = c; n[c]++; }
    for (let better = true; better;) {
      better = false;
      for (let i = 0; i < N; i++) {
        for (let c = 0; c < 6; c++) if (n[c] < 4 && cost(i, c) < cost(i, l[i]) - 1e-6) { n[l[i]]--; n[c]++; l[i] = c; better = true; }
        for (let j = i + 1; j < N; j++) if (l[i] !== l[j] && cost(i, l[j]) + cost(j, l[i]) < cost(i, l[i]) + cost(j, l[j]) - 1e-6) {
          [l[i], l[j]] = [l[j], l[i]]; better = true;
        }
      }
    }
    const same = lab && l.every((v, i) => v === lab[i]);
    lab = l;
    if (same) break;
    cen = cen.map((old, c) => n[c] ? [0, 1, 2].map(k => feats.reduce((s, f, i) => s + (l[i] === c ? f[k] : 0), 0) / n[c]) : old);
  }
  return { lab, cen, total: lab.reduce((s, c, i) => s + cost(i, c), 0) };
}

// Eine nicht gesehene Seite ergänzen: Fünf Seiten legen die sechste eindeutig fest.
export function complete(st) {
  const gaps = st.map((c, i) => c < 0 ? i : -1).filter(i => i >= 0); if (!gaps.length) return parseState(st).error ? null : st;
  if (gaps.length > 4) return null;
  const left = Array(6).fill(4); for (const c of st) if (c >= 0) left[c]--;
  if (left.some(v => v < 0)) return null;
  let found = null, many = false; const t = [...st];
  const go = k => {
    if (many) return;
    if (k === gaps.length) { if (!parseState(t).error) { if (found) many = true; else found = [...t]; } return; }
    for (let c = 0; c < 6; c++) if (left[c]) { left[c]--; t[gaps[k]] = c; go(k + 1); left[c]++; }
    t[gaps[k]] = -1;
  };
  go(0); return many ? null : found;
}

function farthestSeeds(feats) {
  const s = [feats[0]];
  while (s.length < 6) s.push(feats.reduce((a, f) => Math.min(...s.map(q => fdist(q, f))) > Math.min(...s.map(q => fdist(q, a))) ? f : a));
  return s;
}

// layouts: mögliche Zuordnungen Messwert -> Sticker (verschiedene Haltungen beim
// zweiten Foto). Findet die billigste Zuordnung, die einen echten Würfel ergibt.
export function classify(rgbs, layouts) {
  // null = Feld nicht gesehen
  const idx = rgbs.map((c, i) => c ? i : -1).filter(i => i >= 0), N = idx.length;
  const feats = idx.map(i => feature(...rgbs[i]));
  const a = cluster(feats, PROTO), b = cluster(feats, farthestSeeds(feats));
  const best = a.total <= b.total * 1.05 ? a : b;
  const names = permutations([0, 1, 2, 3, 4, 5])
    .map(p => [p.reduce((s, q, c) => s + fdist(best.cen[c], PROTO[q]), 0), p])
    .reduce((x, y) => (y[0] < x[0] ? y : x))[1];
  const lab = best.lab;
  const cost = (i, c) => fdist(feats[i], best.cen[c]) ** 2;
  const swaps = [];
  for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) if (lab[i] !== lab[j])
    swaps.push({ i, j, d: cost(i, lab[j]) + cost(j, lab[i]) - cost(i, lab[i]) - cost(j, lab[j]) });
  swaps.sort((x, y) => x.d - y.d);
  const top = swaps.slice(0, 90);
  const cands = [{ d: 0, s: [] }, ...top.map(s => ({ d: s.d, s: [s] }))];
  for (let x = 0; x < top.length; x++) for (let y = x + 1; y < top.length; y++) cands.push({ d: top[x].d + top[y].d, s: [top[x], top[y]] });
  cands.sort((x, y) => x.d - y.d);
  const place = (l, layout) => { const st = Array(24).fill(-1); idx.forEach((g, i) => { st[layout[g]] = names[l[i]]; }); return st; };
  const refs = []; names.forEach((q, c) => { refs[q] = best.cen[c]; });
  for (const c of cands) {
    const l = [...lab];
    for (const s of c.s) [l[s.i], l[s.j]] = [l[s.j], l[s.i]];
    for (let k = 0; k < layouts.length; k++) {
      const st = complete(place(l, layouts[k]));
      if (st) return { state: st, refs, valid: true, roll: k, repaired: c.s.length };
    }
  }
  return { state: place(lab, layouts[0]), refs, valid: false, roll: 0, repaired: 0 };
}
