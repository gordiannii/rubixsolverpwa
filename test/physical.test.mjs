// node test/physical.test.mjs
// Unabhängige Gegenprobe: eigener Würfel in Bildschirmkoordinaten (x rechts, y hoch,
// z zum Betrachter), eigene Drehmathematik. Aus der App kommen nur Messpunkte und Löser.
import assert from 'node:assert';
import { classify, solve, COLORS } from '../js/cube.js';
import { LAYOUTS, guidePose, projector, CORNER7, stickerPoints } from '../js/vision.js';
// Rodrigues, gegen den Uhrzeigersinn von der Spitze der Achse aus gesehen
const turn = (v, k, deg) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), d = v[0] * k[0] + v[1] * k[1] + v[2] * k[2];
  const x = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]]; return v.map((q, i) => q * c + x[i] * s + k[i] * d * (1 - c)); };
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
// Würfel gerade hinstellen, 45° nach links drehen, nach vorn neigen: Ecke zeigt zum Betrachter
const place = v => turn(turn(v, [0, 1, 0], -45), [1, 0, 0], Math.atan(Math.SQRT1_2) * 180 / Math.PI);
const TOP = place([0, 1, 0]), LEFT = place([0, 0, 1]), RIGHT = place([1, 0, 0]);
assert(TOP[1] > .5 && LEFT[0] < -.5 && RIGHT[0] > .5 && [TOP, LEFT, RIGHT].every(n => n[2] > 0));
const cam = { w: 400, h: 500, f: 600 }, pose = guidePose(cam), size = Math.exp(pose[2]), Z = cam.f / size;
const pts = stickerPoints(CORNER7.map(projector(pose, cam)), [[0, 0]]).map(p => p[0]);
const look = cube => pts.map(([x, y]) => { // sichtbaren Sticker suchen, der im Bild dort liegt
  let b = null, bd = 1e9;
  for (const s of cube) { const c = s.p; if (dot(s.n, [-c[0], -c[1], Z - c[2]]) <= 0) continue;
    const d = Math.hypot(cam.w / 2 + cam.f * c[0] / (Z - c[2]) - x, cam.h / 2 - cam.f * c[1] / (Z - c[2]) - y); if (d < bd) { bd = d; b = s; } }
  assert(bd < 6, 'Messpunkt trifft keinen Sticker: ' + bd); return b.c; });
const twist = (cube, axis, cw) => cube.map(s => dot(s.p, axis) > .1 ? { p: turn(s.p, axis, -cw), n: turn(s.n, axis, -cw), c: s.c } : s);
const whole = (cube, axis, a) => cube.map(s => ({ p: turn(s.p, axis, a), n: turn(s.n, axis, a), c: s.c }));
const solved = cube => { const m = {}; for (const s of cube) (m[s.n.map(v => Math.round(v * 20)).join()] ??= new Set()).add(s.c); return Object.values(m).every(q => q.size === 1); };
const fresh = () => { const out = []; [[0,1,0],[0,0,1],[1,0,0],[0,-1,0],[0,0,-1],[-1,0,0]].forEach((n, c) => { const o = [0, 1, 2].filter(i => !n[i]); for (const a of [-.5, .5]) for (const b of [-.5, .5]) { const p = [...n]; p[o[0]] = a; p[o[1]] = b; out.push({ p: place(p), n: place(n), c }); } }); return out; };
const DIAG = [0, 0, 1], rnd = n => Math.floor(Math.random() * n);
let ok = 0; const N = 200;
for (let i = 0; i < N; i++) {
  let cube = fresh(); for (let k = 0; k < 20; k++) cube = twist(cube, [TOP, LEFT, RIGHT][rnd(3)], 90 * (1 + rnd(3)));
  const back = whole(whole(cube, [1, 0, 0], -180), DIAG, 120 * rnd(3));
  const r = classify([...look(cube), ...look(back)].map(c => COLORS[c].rgb), LAYOUTS);
  assert(r.valid); const sol = solve(r.state);
  for (const m of sol) cube = twist(cube, { U: TOP, F: LEFT, R: RIGHT }[m.face], 90 * m.turns);
  if (solved(cube)) ok++;
}
console.log(`Echter Würfel gelöst: ${ok}/${N}`); assert.equal(ok, N);
