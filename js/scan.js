// Live-Scan: Aus den gefundenen Feldern wird in jedem Bild die Würfellage berechnet. Während
// man dreht, lernt der Scan Seite für Seite dazu und erkennt gelernte Seiten wieder.
import { STICKERS, FACES, FACE_NAMES, MOVES, applyMove, feature, fdist } from './cube.js';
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

const NEED = 4; // so viele gerade Bilder je Feld
// Farben zählen nur, wenn die Seite höchstens 18° gekippt ist. Schräg gesehen spiegelt sie die
// Umgebung, dann verschwimmen Rot/Orange und Weiß/Gelb.
export const STRAIGHT = Math.cos(18 * Math.PI / 180);

export class LiveScan {
  constructor() {
    this.known = Array(24).fill(null); this.quality = Array(24).fill(0);
    this.hits = Array(6).fill(0); this.best = Array(6).fill(0); this.shots = Array(6).fill(null);
    this.seen = Array(24).fill(0); this.log = Array.from({ length: 24 }, () => []); this.color = Array(24).fill(null);
    this.tilt = Array(6).fill(90);
    this.locked = false; this.good = 0; this.bad = 99; this.pose = null; this.patches = [];
  }
  get done() { return this.hits.every(h => h >= NEED); }
  sideDone(f) { return this.hits[f] >= NEED; }

  // Für die Anzeige: offene Seite, die am ehesten zur Kamera zeigt, und wohin sie noch gekippt ist
  aim(cam) {
    if (!this.locked) return null;
    const pr = projectR(this.pose.p, this.pose.R, cam), ks = FACE.map((F, f) => this.sideDone(f) ? -1 : facing(pr, F.n)), f = ks.indexOf(Math.max(...ks));
    if (ks[f] < .3) return null;
    const v = add(pr.eye, FACE[f].n, -1), l = Math.hypot(...v), d = FACE[f].n.map((q, i) => q - v[i] / l), R = this.pose.R;
    return { f, straight: ks[f] >= STRAIGHT, x: dot(R[0], d), y: -dot(R[1], d), part: Math.min(1, this.hits[f] / NEED), at: pr(FACE[f].n) };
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
      return b.d < .3 + this.bad * .015 && (this.bad < 4 || b.n < 1.5 || b.col < .5) ? b.k
        : b.d < .85 && c.d > b.d + .35 && b.n >= 1.5 && b.col < .3 ? b.k : -1; // frontal gesehen kann die Kippung umspringen
    }
    if (!this.known.some(Boolean)) return nearestSym(cube.R, FRONT)[0];
    const l = list.filter(x => x.m >= 3 && x.n >= 1.5).map(x => ({ ...x, w: x.col + (cube.pairs.length - x.m) * .03 })).sort((x, y) => x.w - y.w);
    return l.length && l[0].col < .24 && (!l[1] || l[1].w > l[0].w + .09) ? l[0].k : -1;
  }
  // grab(): liefert das aktuelle Kamerabild für die spätere Kontrolle
  update(cam, smp, grab) {
    const recent = this.bad < 22, r = findCube(cam, smp, this.bad < 8 ? this.pose : null); this.patches = r.patches;
    const k = r.cube ? this.name(r.cube, recent) : -1;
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
    if (!this.calm || !FACE.some(F => facing(pr, F.n) >= STRAIGHT)) return;
    const extra = [];
    for (let i = 0; i < 24; i++) {
      const f = i >> 2; if (this.pose.pairs.some(p => p.i === i) || facing(pr, FACE[f].n) < STRAIGHT || this.pose.pairs.filter(p => p.i >> 2 === f && !p.q.weak).length < 3) continue;
      const s = STICKERS[i], [a, b] = other(s.n), c = add(s.p.map(v => v / 2), s.n, .5);
      const px = [[0, 0], [.2, .2], [-.2, .2], [.2, -.2], [-.2, -.2], [.1, 0], [-.1, 0], [0, .1], [0, -.1]].map(([x, y]) => pr(add(add(c, a, x), b, y)));
      if (px.some(([x, y]) => x < 2 || y < 2 || x > cam.w - 2 || y > cam.h - 2)) continue;
      const rgb = px.map(([x, y]) => smp.rgb(x, y)), mid = [0, 1, 2].map(j => rgb.map(v => v[j]).sort((x, y) => x - y)[4]);
      if (rgb.every(v => Math.abs(v[0] - mid[0]) + Math.abs(v[1] - mid[1]) + Math.abs(v[2] - mid[2]) < 26 + .2 * Math.max(...mid))) extra.push({ i, q: { rgb: mid, weak: true, late: true } });
    }
    const pic = {};
    for (const { i, q } of [...this.pose.pairs, ...extra]) {
      const f = i >> 2, k = facing(pr, FACE[f].n); if (k < STRAIGHT) continue;
      this.seen[i]++;
      // Farbe: Median vieler Bilder, halb verdeckte Felder nur solange es nichts Besseres gibt
      const L = this.log[i]; L.push({ rgb: q.rgb, v: k - (q.weak ? .5 : 0) }); L.sort((a, b) => b.v - a.v); L.length = Math.min(L.length, 25);
      const ok = L.filter(x => x.v > L[0].v - .1); this.color[i] = [0, 1, 2].map(c => ok.map(x => x.rgb[c]).sort((a, b) => a - b)[ok.length >> 1]);
      pic[f] = (pic[f] || 0) + 1;
    }
    FACE.forEach((F, f) => {
      const k = facing(pr, F.n); if (!pic[f]) return;
      this.tilt[f] = Math.min(this.tilt[f], Math.acos(Math.min(1, k)) * 180 / Math.PI);
      this.hits[f] = Math.min(...this.seen.slice(f * 4, f * 4 + 4));
      const v = k + pic[f] * .1; if (v > this.best[f] + .004) { this.best[f] = v; this.shots[f] = { pts: F.corners.map(pr), ...(grab ? grab() : {}) }; }
      if (this.shots[f]) this.shots[f].rgb = this.color.slice(f * 4, f * 4 + 4);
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
