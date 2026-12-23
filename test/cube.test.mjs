// node test/cube.test.mjs
import assert from 'node:assert';
import { MOVES, SOLVED, applyMove, solve, isSolved, parseState, classify, COLORS, STICKERS } from '../js/cube.js';
const M = n => MOVES.find(m => m.name === n);
const run = (s, seq) => seq.split(' ').reduce((a, n) => applyMove(a, M(n)), s);
assert(isSolved(run(SOLVED, "R R R R")));
let s = SOLVED; for (let i = 0; i < 6; i++) s = run(s, "R U R' U'"); assert(isSolved(s));
// Sune hat Ordnung 6, ein falscher Drehsinn würde das nicht verraten: U bringt F nach L.
const at = (st, p, f) => st[STICKERS.findIndex(q => q.p.join() === p && q.face === f)];
assert.equal(at(run(SOLVED, 'U'), '-1,1,1', 'L'), 1);
assert.equal(at(run(SOLVED, 'R'), '1,1,1', 'U'), 1);
assert.equal(at(run(SOLVED, 'F'), '1,1,1', 'R'), 0);
const rnd = n => Math.floor(Math.random() * n);
let max = 0, tmax = 0, hist = {};
for (let i = 0; i < 400; i++) {
  let st = SOLVED; for (let k = 0; k < 25; k++) st = applyMove(st, MOVES[rnd(9)]);
  const t = performance.now(), sol = solve(st); tmax = Math.max(tmax, performance.now() - t);
  assert(isSolved(sol.reduce(applyMove, st))); max = Math.max(max, sol.length); hist[sol.length] = (hist[sol.length] || 0) + 1;
  // Verdrehter Eckstein muss auffallen
  const bad = [...st]; const f = STICKERS.map((q, i) => [q, i]).filter(([q]) => q.p.join() === '1,1,1').map(x => x[1]);
  [bad[f[0]], bad[f[1]], bad[f[2]]] = [st[f[1]], st[f[2]], st[f[0]]]; assert(parseState(bad).error);
}
console.log('Löser ok, max Züge', max, 'max ms', tmax.toFixed(0), hist);
// Farben mit Rauschen, ungleicher Helligkeit und warmem Licht
let ok = 0; const N = 300, id = [...Array(24).keys()];
for (let i = 0; i < N; i++) {
  let st = SOLVED; for (let k = 0; k < 25; k++) st = applyMove(st, MOVES[rnd(9)]);
  const face = [...Array(6)].map(() => .55 + Math.random() * .5), warm = Math.random() * .3;
  const rgb = st.map((c, j) => COLORS[c].rgb.map((v, q) => Math.max(0, Math.min(255, (v * [1, 1 - warm * .3, 1 - warm][q]) * face[j >> 2] + (Math.random() - .5) * 24))));
  const r = classify(rgb, [id]); if (r.valid && r.state.every((c, j) => c === st[j])) ok++;
}
console.log(`Farben ${ok}/${N}`); assert(ok / N > .97);
