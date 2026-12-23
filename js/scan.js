// Live-Scan: Aus den gefundenen Feldern wird in jedem Bild die Würfellage berechnet. Während
// man dreht, lernt der Scan Seite für Seite dazu und erkennt gelernte Seiten wieder.
import { STICKERS, FACES, FACE_NAMES, feature, fdist, candidates } from './cube.js';
import { projectR, add, other, R0 } from './vision.js';
import { findCube, relabel, nearestSym, angle, SYM } from './pose.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const FACE = FACE_NAMES.map((name, f) => {
  const n = FACES[name], [a, b] = other(n), P = (x, y) => add(add(n, a, x), b, y);
  return { n, corners: [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], uv: STICKERS.slice(f * 4, f * 4 + 4).map(s => [(dot(s.p, a) / 2 + 1) / 2, (dot(s.p, b) / 2 + 1) / 2]) };
});
// Abstand zur ähnlichsten von mehreren gemerkten Farbvarianten (Glanz, Schatten), 0..1
const near = (f, list) => { let m = 60; for (const v of list) m = Math.min(m, fdist(f, v)); return m / 60; };
const facing = (pr, n) => { const v = add(pr.eye, n, -1); return dot(v, n) / Math.hypot(...v); };
const FRONT = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

const NEED = 3; // so viele Bilder je Feld

export class LiveScan {
  constructor() {
    this.known = Array(24).fill(null); this.quality = Array(24).fill(0);
    this.hits = Array(6).fill(0); this.best = Array(6).fill(0); this.shots = Array(6).fill(null);
    this.seen = Array(24).fill(0); this.log = Array.from({ length: 24 }, () => []); this.color = Array(24).fill(null);
    this.locked = false; this.good = 0; this.bad = 99; this.pose = null; this.patches = [];
  }
  get done() { return this.hits.every(h => h >= NEED); }
  sideDone(f) { return this.hits[f] >= NEED; }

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
    this.pose = relabel(r.cube, k); this.bad = 0; this.good++;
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
    const extra = [];
    for (let i = 0; i < 24; i++) {
      const f = i >> 2; if (this.pose.pairs.some(p => p.i === i) || facing(pr, FACE[f].n) < .45 || this.pose.pairs.filter(p => p.i >> 2 === f && !p.q.weak).length < 3) continue;
      const s = STICKERS[i], [a, b] = other(s.n), c = add(s.p.map(v => v / 2), s.n, .5);
      const px = [[0, 0], [.2, .2], [-.2, .2], [.2, -.2], [-.2, -.2], [.1, 0], [-.1, 0], [0, .1], [0, -.1]].map(([x, y]) => pr(add(add(c, a, x), b, y)));
      if (px.some(([x, y]) => x < 2 || y < 2 || x > cam.w - 2 || y > cam.h - 2)) continue;
      const rgb = px.map(([x, y]) => smp.rgb(x, y)), mid = [0, 1, 2].map(j => rgb.map(v => v[j]).sort((x, y) => x - y)[4]);
      if (rgb.every(v => Math.abs(v[0] - mid[0]) + Math.abs(v[1] - mid[1]) + Math.abs(v[2] - mid[2]) < 26 + .2 * Math.max(...mid))) extra.push({ i, q: { rgb: mid, weak: true, late: true } });
    }
    const pic = {};
    for (const { i, q } of [...this.pose.pairs, ...extra]) {
      const f = i >> 2, k = facing(pr, FACE[f].n); if (k < .45) continue;
      this.seen[i]++;
      // Farbe: Median vieler Bilder, halb verdeckte Felder nur solange es nichts Besseres gibt
      const L = this.log[i]; L.push({ rgb: q.rgb, v: k - (q.weak ? .5 : 0) }); L.sort((a, b) => b.v - a.v); L.length = Math.min(L.length, 25);
      const ok = L.filter(x => x.v > L[0].v - .15); this.color[i] = [0, 1, 2].map(c => ok.map(x => x.rgb[c]).sort((a, b) => a - b)[ok.length >> 1]);
      pic[f] = (pic[f] || 0) + 1;
    }
    FACE.forEach((F, f) => {
      const k = facing(pr, F.n); if (!pic[f]) return;
      this.hits[f] = Math.min(...this.seen.slice(f * 4, f * 4 + 4));
      const v = k + pic[f] * .1; if (v > this.best[f] + .004) { this.best[f] = v; this.shots[f] = { pts: F.corners.map(pr), ...(grab ? grab() : {}) }; }
      if (this.shots[f]) this.shots[f].rgb = this.color.slice(f * 4, f * 4 + 4);
    });
  }
}

// Beim Lösen: Lage und tatsächliche Stellung des Würfels in jedem Bild.
export class SolveView {
  constructor(refs) { this.refs = refs; this.pose = null; this.bad = 99; this.cands = null; this.id = ''; this.n = 0; }
  expect(states, step) { this.states = states; this.step = step; this.cands = null; this.n = 0; this.id = ''; }
  // Liefert {pose, state, n}: state ist die erkannte Stellung, n wie viele Bilder in Folge
  update(cam, smp) {
    const recent = this.bad < 8, r = findCube(cam, smp, recent ? this.pose : null); this.patches = r.patches;
    if (!r.cube) { this.n = 0; if (++this.bad >= 8) this.pose = null; return { pose: this.pose }; }
    // Benennung so, dass oben/links/rechts den Seiten U/F/R entspricht; nahe der Grenze nicht springen
    let k = nearestSym(r.cube.R, R0)[0];
    if (recent) { const [j, d] = nearestSym(r.cube.R, this.pose.R); if (d < .6 && angle(relabel(r.cube, j).R, R0) < 1.05) k = j; }
    this.pose = relabel(r.cube, k); this.bad = 0;
    const st = this.pose.pairs.length >= 7 ? this.locate() : null, id = st ? st.join() : '';
    this.n = st && id === this.id ? this.n + 1 : st ? 1 : 0; this.id = id;
    return { pose: this.pose, state: st, n: this.n };
  }
  locate() {
    this.cands ??= candidates(this.states, this.step);
    const P = this.pose.pairs, D = P.map(({ q }) => { const f = feature(...q.rgb); return this.refs.map(r => near(f, Array.isArray(r[0]) ? r : [r])); });
    const cost = this.cands.map(c => P.reduce((s, { i }, n) => s + D[n][c.st[i]], 0) / P.length);
    let b = 0; cost.forEach((c, i) => { if (c + this.cands[i].cost * .004 < cost[b] + this.cands[b].cost * .004) b = i; });
    if (cost[b] > .25) return null;
    const see = c => P.map(({ i }) => c.st[i]).join(), mine = see(this.cands[b]);
    return cost.some((c, i) => c < cost[b] + .05 && see(this.cands[i]) !== mine) ? null : this.cands[b].st;
  }
}
