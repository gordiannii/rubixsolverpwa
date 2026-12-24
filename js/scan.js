// Live-Scan: Aus den gefundenen Feldern wird in jedem Bild die Würfellage berechnet. Während
// man dreht, lernt der Scan Seite für Seite dazu und erkennt gelernte Seiten wieder.
import { STICKERS, FACES, FACE_NAMES, MOVES, applyMove, classify, feature, fdist } from './cube.js';
import { projectR, add, other } from './vision.js';
import { findCube, relabel, nearestSym, angle, SYM } from './pose.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const FACE = FACE_NAMES.map((name, f) => {
  const n = FACES[name], [a, b] = other(n), P = (x, y) => add(add(n, a, x), b, y);
  return { n, corners: [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], uv: STICKERS.slice(f * 4, f * 4 + 4).map(s => [(dot(s.p, a) / 2 + 1) / 2, (dot(s.p, b) / 2 + 1) / 2]) };
});
// Abstand zur ähnlichsten von mehreren gemerkten Farbvarianten (Glanz, Schatten), 0..1
const near = (f, list) => { let m = 60; for (const v of list) m = Math.min(m, fdist(f, v)); return m / 60; };
export const facing = (pr, n) => { const v = add(pr.eye, n, -1); return dot(v, n) / Math.hypot(...v); };
const FRONT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

// Wie quadratisch sind die Felder im Bild? 1 = genau von vorne. Jedes freie Feld zählt mit seiner
// eigenen Form, sind alle vier frei, zusätzlich ihre Anordnung.
function squareness(four, f) {
  const ratio = (p, q, m) => { const h = Math.hypot(p - q, 2 * m); return Math.sqrt(Math.max(0, (p + q - h) / (p + q + h))); };
  const free = four.filter(p => p && !p.q.weak); if (free.length < 2) return 0;
  const own = free.map(({ q }) => ratio(q.xx, q.yy, q.xy)).sort((x, y) => x - y), mid = own[own.length >> 1];
  if (free.length < 4) return mid;
  const uv = FACE[f].uv, at = (u, v) => { const p = four[uv.findIndex(t => (t[0] > .5) === u && (t[1] > .5) === v)].q; return [p.x, p.y]; };
  const [a, b, c, d] = [at(false, false), at(true, false), at(true, true), at(false, true)];
  const U = [b[0] - a[0] + c[0] - d[0], b[1] - a[1] + c[1] - d[1]], V = [d[0] - a[0] + c[0] - b[0], d[1] - a[1] + c[1] - b[1]];
  return ratio(U[0] ** 2 + U[1] ** 2, V[0] ** 2 + V[1] ** 2, U[0] * V[0] + U[1] * V[1]);
}

// Ist an mindestens drei Kanten des Felds der schwarze Rand sichtbar?
function framed(pr, { i, q }, smp) {
  const s = STICKERS[i], [a, b] = other(s.n), c = add(s.p.map(v => v / 2), s.n, .5), top = Math.max(...q.rgb) * .6 + 4;
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([x, y]) => [-.2, .2].every(t => [.41, .45, .49, .53].some(h => {
    const p = pr(add(add(c, a, x * h + y * t), b, y * h + x * t)); return Math.max(...smp.rgb(p[0], p[1])) < top;
  }))).length >= 3;
}

const NEED = 4; // so viele gerade Bilder je Feld
// Farben zählen nur, wenn die Seite höchstens 18° gekippt ist. Schräg gesehen spiegelt sie die
// Umgebung, dann verschwimmen Rot/Orange und Weiß/Gelb.
export const STRAIGHT = Math.cos(18 * Math.PI / 180);

export class LiveScan {
  constructor() {
    this.known = Array(24).fill(null); this.quality = Array(24).fill(0);
    this.hits = Array(6).fill(0); this.best = Array(6).fill(0); this.shots = Array(6).fill(null);
    this.frames = Array.from({ length: 6 }, () => []); this.square = Array(6).fill(false); this.seen = Array(24).fill(0);
    this.tilt = Array(6).fill(90);
    this.locked = false; this.good = 0; this.bad = 99; this.pose = null; this.patches = [];
  }
  get done() { return this.hits.every(h => h >= NEED); }
  sideDone(f) { return this.hits[f] >= NEED; }

  // Alle bisherigen Messungen neu zuordnen. Mit jeder Seite wird das Bild der sechs Farben genauer.
  sort(fast = true) {
    if (!this.shots.some(Boolean)) return null;
    this.fresh = false; return this.guess = classify(this.shots.flatMap(q => q?.rgb ?? [null, null, null, null]), [STICKERS.map((_, i) => i)], fast);
  }
  // Genug gesehen? Einzelne verdeckte Felder dürfen fehlen, wenn trotzdem nur ein Würfel passt.
  get enough() { return this.seen.filter(n => n >= NEED).length >= 17 && this.hits.filter(h => h >= NEED).length >= 3; }
  // Für die Anzeige: offene Seite, die am ehesten zur Kamera zeigt, und wohin sie noch gekippt ist
  aim(cam) {
    if (!this.locked) return null;
    const pr = projectR(this.pose.p, this.pose.R, cam), ks = FACE.map((F, f) => this.sideDone(f) ? -1 : facing(pr, F.n)), f = ks.indexOf(Math.max(...ks));
    if (ks[f] < .3) return null;
    const v = add(pr.eye, FACE[f].n, -1), l = Math.hypot(...v), d = FACE[f].n.map((q, i) => q - v[i] / l), R = this.pose.R;
    return { f, straight: this.square[f], x: dot(R[0], d), y: -dot(R[1], d), part: Math.min(1, this.hits[f] / NEED), at: pr(FACE[f].n) };
  }

  // Welche der 24 Benennungen passt? Nähe zur letzten Lage und die gelernten Farben entscheiden.
  name(cube, recent) {
    const list = SYM.map(({ S, map }, k) => {
      let c = 0, n = 0, m = 0; for (const { i, q } of cube.pairs) { const w = this.known[map[i]]; if (w) { const t = (this.quality[map[i]] > .55 ? 1 : .4) * (q.weak ? .5 : 1); c += t * near(feature(...q.rgb), w); n += t; m++; } }
      return { k, n, m, col: n ? c / n : 0, S };
    });
    if (recent) {
      // Zwischen zwei Bildern bewegt sich der Würfel kaum, die nächste Benennung läge 90° entfernt.
      // Farben ändern sich durch Glanz und Belichtung und dürfen nur nach einer Lücke mitreden.
      for (const l of list) l.d = angle(relabel(cube, l.k).R, this.pose.R);
      const [b, c] = list.sort((x, y) => x.d - y.d);
      // Nach einer Lücke darf keine andere Benennung farblich deutlich besser passen
      const rest = Math.min(...list.filter(x => x.n >= 1.5).map(x => x.col)), fits = b.n >= 1.5 && b.col < rest + .06;
      return b.d < .3 + this.bad * .01 && (this.bad < 3 || (fits && b.col < .4)) ? b.k
        : b.d < .8 && c.d > b.d + .35 && fits && b.col < .25 ? b.k : -1; // frontal gesehen kann die Kippung umspringen
    }
    if (!this.known.some(Boolean)) return nearestSym(cube.R, FRONT)[0];
    const l = list.filter(x => x.m >= 3 && x.n >= 1.5).map(x => ({ ...x, w: x.col + (cube.pairs.length - x.m) * .03 })).sort((x, y) => x.w - y.w);
    return l.length && l[0].col < .22 && (!l[1] || l[1].w > l[0].w + .12) ? l[0].k : -1;
  }
  // grab(): liefert das aktuelle Kamerabild für die spätere Kontrolle
  update(cam, smp, grab) {
    const recent = this.bad < 22, r = findCube(cam, smp, this.bad < 8 ? this.pose : null); this.patches = r.patches;
    let k = r.cube ? this.name(r.cube, recent) : -1;
    // Neu gefundene Würfel erst übernehmen, wenn mehrere Bilder in Folge dieselbe Benennung ergeben
    if (k >= 0 && !recent && this.pose) {
      const R = relabel(r.cube, k).R, C = this.again; this.again = { R, n: C && angle(C.R, R) < .35 ? C.n + 1 : 1 };
      if (this.again.n < 4) return this.locked;
    } else if (k < 0 || recent) this.again = null;
    if (k < 0) {
      this.good = 0; if (++this.bad >= 8) this.locked = false;
      // Würfel klar zu sehen, passt aber nicht zum Gelernten: vorläufig gemerkte Farben verwerfen
      this.odd = r.cube ? (this.odd || 0) + 1 : 0;
      if (this.odd > 20) { this.odd = 0; this.known.forEach((_, i) => { if (this.quality[i] < .5) { this.known[i] = null; this.quality[i] = 0; } }); }
      return this.locked;
    }
    this.odd = 0;
    const old = this.bad < 2 && this.pose, now = relabel(r.cube, k), size = Math.exp(now.p[2]);
    this.calm = old && Math.hypot(now.p[0] - old.p[0], now.p[1] - old.p[1]) < size * .09; // sonst verwischt
    this.pose = now; this.bad = 0; this.good++;
    if (this.good >= 2) { this.locked = true; this.learn(cam, grab, smp); }
    return this.locked;
  }
  learn(cam, grab, smp) {
    const pr = projectR(this.pose.p, this.pose.R, cam);
    for (const { i, q, on } of this.pose.pairs) {
      const k = facing(pr, FACE[i >> 2].n);
      if (k > .35 && !q.weak && on >= .75 && k > this.quality[i] - .25) {
        const f = feature(...q.rgb), w = this.known[i] ??= []; if (!w.length || near(f, w) > .17) { w.push(f); if (w.length > 7) w.splice(1, 1); } this.quality[i] = Math.max(this.quality[i], k);
      }
    }
    // Feld nicht als Fläche gefunden (z. B. dunkles Blau im Schatten), aber drei Nachbarn sitzen:
    // Farbe an der berechneten Stelle ablesen, wenn sie dort gleichmäßig ist
    this.square.fill(false);
    if (this.pause || !this.calm || !FACE.some(F => facing(pr, F.n) >= STRAIGHT)) return;
    const extra = [];
    for (let i = 0; i < 24; i++) {
      const f = i >> 2; if (this.pose.pairs.some(p => p.i === i) || facing(pr, FACE[f].n) < STRAIGHT || this.pose.pairs.filter(p => p.i >> 2 === f && !p.q.weak).length < 3) continue;
      const s = STICKERS[i], [a, b] = other(s.n), c = add(s.p.map(v => v / 2), s.n, .5);
      const px = [[0, 0], [.2, .2], [-.2, .2], [.2, -.2], [-.2, -.2], [.1, 0], [-.1, 0], [0, .1], [0, -.1]].map(([x, y]) => pr(add(add(c, a, x), b, y)));
      if (px.some(([x, y]) => x < 2 || y < 2 || x > cam.w - 2 || y > cam.h - 2)) continue;
      const rgb = px.map(([x, y]) => smp.rgb(x, y)), mid = [0, 1, 2].map(j => rgb.map(v => v[j]).sort((x, y) => x - y)[4]);
      if (rgb.every(v => Math.abs(v[0] - mid[0]) + Math.abs(v[1] - mid[1]) + Math.abs(v[2] - mid[2]) < 26 + .2 * Math.max(...mid))) { const [x, y] = px[0]; extra.push({ i, q: { x, y, rgb: mid, weak: true } }); }
    }
    FACE.forEach((F, f) => {
      const k = facing(pr, F.n); if (k < STRAIGHT) return;
      // Nicht ganz freie Felder zählen nur, wenn ihr schwarzer Rand zu sehen ist: Sonst liegt
      // vielleicht ein Finger darauf und die Hautfarbe ginge als Orange durch.
      const four = [0, 1, 2, 3].map(j => {
        const p = this.pose.pairs.find(p => p.i === f * 4 + j) ?? extra.find(p => p.i === f * 4 + j); return p && p.q.weak && !framed(pr, p, smp) ? undefined : p;
      });
      // Zweite Prüfung direkt am Bild, unabhängig von der berechneten Lage: Frei sichtbare Felder
      // müssen quadratisch sein. Ein schräges Bild scheitert hier auch bei falscher Lage.
      const flat = squareness(four, f); if (flat < STRAIGHT - .015) return;
      this.square[f] = true;
      const L = this.frames[f], v = Math.min(k, flat); L.push({ v, rgb: four.map(p => p ? p.q.rgb : null) }); L.sort((x, y) => y.v - x.v); L.length = Math.min(L.length, 25);
      four.forEach((p, j) => { if (p) this.seen[f * 4 + j]++; });
      this.hits[f] = Math.min(...this.seen.slice(f * 4, f * 4 + 4)); this.tilt[f] = Math.acos(Math.min(1, L[0].v)) * 180 / Math.PI;
      const full = v + four.filter(Boolean).length * .05; if (full > this.best[f] + .001) { this.best[f] = full; this.shots[f] = { pts: F.corners.map(pr), ...(grab ? grab() : {}) }; }
      // Median über alle geraden Bilder dieser Seite
      this.shots[f].rgb = [0, 1, 2, 3].map(j => { const l = L.map(x => x.rgb[j]).filter(Boolean); return l.length ? [0, 1, 2].map(c => l.map(x => x[c]).sort((x, y) => x - y)[l.length >> 1]) : null; });
      this.fresh = true;
    });
  }
}

// Beim Lösen: Lage und tatsächliche Stellung in jedem Bild. Die Seiten behalten ihre Namen aus
// dem Plan, egal von wo man schaut – sonst würde der Pfeil auf die falsche Seite zeigen.
export class SolveView {
  constructor(refs) { this.refs = refs; this.pose = null; this.bad = 99; this.id = ''; this.n = 0; }
  expect(states, step) {
    this.n = 0; this.id = ''; this.base = []; const seen = new Set();
    const push = (st, kind, c) => { const id = st.join(); if (!seen.has(id)) { seen.add(id); this.base.push({ st, kind, c, id }); } };
    push(states[step], 'before', 0); if (states[step + 1]) push(states[step + 1], 'after', 0);
    states.forEach(st => push(st, 'path', .015));
    for (const st of states.slice(Math.max(0, step - 1), step + 2)) for (const m of MOVES) push(applyMove(st, m), 'wrong', .02);
  }
  update(cam, smp) {
    const r = findCube(cam, smp, this.bad < 8 ? this.pose : null); this.patches = r.patches;
    if (!r.cube) { this.n = 0; this.bad++; return { pose: this.bad < 8 ? this.pose : null }; }
    const hit = this.identify(r.cube);
    if (hit.k < 0 && this.odd > 12) { this.odd++; this.n = 0; return { pose: this.pose }; }
    if (hit.k < 0) { this.n = 0; this.bad++; return { pose: null, unsure: true, cost: hit.cost }; }
    this.pose = relabel(r.cube, hit.k); this.bad = 0; this.odd = hit.base ? 0 : (this.odd || 0) + 1;
    const b = hit.base; this.n = b && b.id === this.id ? this.n + 1 : b ? 1 : 0; this.id = b ? b.id : '';
    return { pose: this.pose, state: b?.st, kind: b?.kind, n: this.n, cost: hit.cost };
  }
  identify(cube) {
    const P = cube.pairs, D = P.map(({ q }) => { const f = feature(...q.rgb); return this.refs.map(r => near(f, Array.isArray(r[0]) ? r : [r])); });
    let ks = SYM.map((_, k) => k), dist = ks.map(() => 0), held = false;
    if (this.pose) {
      dist = SYM.map((_, k) => angle(relabel(cube, k).R, this.pose.R));
      const near = dist.indexOf(Math.min(...dist));
      // Passt die gehaltene Benennung lange zu keiner Stellung, wurde schnell umgegriffen: neu suchen
      if (this.bad < 6 && dist[near] < .35 + this.bad * .02 && !(this.odd > 12 && this.odd % 3 === 0)) { ks = [near]; held = true; }
    }
    const all = [];
    for (const k of ks) for (const base of this.base) {
      let c = 0; P.forEach(({ i }, n) => { c += D[n][base.st[SYM[k].map[i]]]; });
      c /= P.length; all.push({ k, base, cost: c, v: c + base.c + (this.pose && !(this.odd > 12) ? Math.min(dist[k], 1.6) * .05 : 0) });
    }
    all.sort((x, y) => x.v - y.v); const b = all[0];
    const look = h => P.map(({ i }) => h.base.st[SYM[h.k].map[i]]).join(), full = h => SYM[h.k].map.map(j => h.base.st[j]).join();
    const mine = look(b), whole = full(b), few = P.length < (held ? 5 : 7);
    const rival = all.some(h => h.v < b.v + .04 && (h.k !== b.k ? full(h) !== whole || h.base.kind !== b.base.kind : look(h) !== mine));
    if (few || b.cost > .27 || rival) return { k: held ? ks[0] : -1, base: null, cost: b.cost };
    return { k: b.k, base: b.base, cost: b.cost };
  }
  // Plan auf den jetzigen Blickwinkel umschreiben: liefert dieselbe Stellung in neuer Benennung
  turnTo(R, st) {
    const [k] = nearestSym(this.pose.R, R), out = Array(24); SYM[k].map.forEach((j, i) => { out[j] = st[i]; });
    this.pose = relabel(this.pose, k); return out;
  }
}
