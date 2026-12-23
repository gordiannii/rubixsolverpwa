// Findet die farbigen Felder als gleichmäßige Flächen mit dunklem Rand und setzt daraus
// Seiten (2x2) und die Lage des Würfels zusammen. Braucht keine schwarze Mittellinie.

// Bild in gleichfarbige Flächen zerlegen und nur feldförmige behalten.
export function findPatches(smp) {
  const { width: w, height: h, data: d } = smp.i, N = w * h;
  // leicht glätten (3x3)
  const im = [0, 1, 2].map(c => {
    const t = new Float32Array(N), o = new Float32Array(N);
    for (let y = 0; y < h; y++) for (let x = 1; x < w - 1; x++) { const k = y * w + x; t[k] = (d[(k - 1) * 4 + c] + 2 * d[k * 4 + c] + d[(k + 1) * 4 + c]) / 4; }
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const k = y * w + x; o[k] = (t[k - w] + 2 * t[k] + t[k + w]) / 4; }
    return o;
  });
  const [r, g, b] = im, lab = new Int32Array(N), out = [], q = new Int32Array(N), minA = N * .0012, maxA = N * .12;
  const diff = (i, j) => Math.abs(r[i] - r[j]) + Math.abs(g[i] - g[j]) + Math.abs(b[i] - b[j]);
  let id = 0; const keep = new Set();
  for (let y = 4; y < h - 4; y += 4) for (let x = 4; x < w - 4; x += 4) {
    const s = y * w + x; if (lab[s]) continue;
    const top = Math.max(r[s], g[s], b[s]); if (top < 38) continue;
    if (diff(s, s + 2) + diff(s, s - 2) + diff(s, s + 2 * w) + diff(s, s - 2 * w) > 20 + top * .2) continue;
    id++; let n = 0, e = 1, R = r[s], G = g[s], B = b[s], sx = 0, sy = 0, xx = 0, xy = 0, yy = 0, edge = false;
    q[0] = s; lab[s] = id;
    while (n < e) {
      const k = q[n++], X = k % w, Y = (k / w) | 0, m = Math.min(1 / n, 1), a = Math.max(m, .002);
      R += (r[k] - R) * a; G += (g[k] - G) * a; B += (b[k] - B) * a;
      sx += X; sy += Y; xx += X * X; xy += X * Y; yy += Y * Y;
      if (X < 3 || Y < 3 || X > w - 4 || Y > h - 4) { edge = true; continue; }
      const tol = 20 + .22 * Math.max(R, G, B), step = 9 + .07 * Math.max(R, G, B);
      for (const j of [k - 1, k + 1, k - w, k + w]) if (!lab[j] && Math.abs(r[j] - R) + Math.abs(g[j] - G) + Math.abs(b[j] - B) < tol && diff(j, k) < step) { lab[j] = id; q[e++] = j; }
    }
    if (n < minA || n > maxA) continue;
    // Felder sind konvex: Löcher durch Logo oder Glanz zeilenweise schließen
    const lo = new Map(), hi = new Map();
    for (let i = 0; i < n; i++) { const X = q[i] % w, Y = (q[i] / w) | 0; if (!(lo.get(Y) <= X)) lo.set(Y, X); if (!(hi.get(Y) >= X)) hi.set(Y, X); }
    const hit = n; n = sx = sy = xx = xy = yy = 0;
    for (const [Y, a] of lo) for (let X = a; X <= hi.get(Y); X++) { n++; sx += X; sy += Y; xx += X * X; xy += X * Y; yy += Y * Y; }
    if (hit / n < .62) continue;
    let weak = edge || hit / n < .8;
    const cx = sx / n, cy = sy / n, cxx = xx / n - cx * cx, cxy = xy / n - cx * cy, cyy = yy / n - cy * cy, det = cxx * cyy - cxy * cxy;
    // Für jedes Parallelogramm gilt Fläche²/det = 144, egal wie es im Raum liegt
    const shape = n * n / det; if (shape < 80 || shape > 200) continue; if (shape < 128 || shape > 160) weak = true;
    // Rand: knapp außerhalb muss es überwiegend deutlich dunkler sein
    const l1 = Math.sqrt((cxx + cyy) / 2 + Math.hypot((cxx - cyy) / 2, cxy)), inner = Math.max(R, G, B);
    let dark = 0, all = 0;
    for (let i = 0; i < 32; i++) {
      const u = Math.cos(i * Math.PI / 16), v = Math.sin(i * Math.PI / 16); let t = 0;
      while (t < l1 * 3) { const k = Math.round(cy + v * t) * w + Math.round(cx + u * t); if (lab[k] !== id) break; t++; }
      let m = 999; for (let p = 1; p < 2 + l1 * .45; p++) { const X = Math.round(cx + u * (t + p)), Y = Math.round(cy + v * (t + p)); if (X < 2 || Y < 2 || X >= w - 2 || Y >= h - 2) { m = -1; break; } const k = Y * w + X; m = Math.min(m, Math.max(r[k], g[k], b[k])); }
      if (m < 0 || m > 900) continue; // Rand außerhalb des Bilds
      all++; if (m < inner * .7 + 4) dark++;
    }
    if (all < 8 || dark / all < .35) continue; if (dark / all < .6) weak = true;
    const K = smp.k;
    out.push({ x: (cx + .5) / K, y: (cy + .5) / K, xx: cxx / K / K, xy: cxy / K / K, yy: cyy / K / K, area: n / K / K, rgb: [R, G, B], shape, dark: dark / all, weak });
    keep.add(id);
    for (const [Y, a] of lo) for (let X = a; X <= hi.get(Y); X++) lab[Y * w + X] = id; // erst jetzt, sonst schluckt ein heller Tisch den Würfel
  }
  // Abstand zur nächsten Feldkante, auch von halb verdeckten Feldern
  const D = new Float32Array(N).fill(60);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const k = y * w + x, l = lab[k]; if (keep.has(l) && (lab[k - 1] !== l || lab[k + 1] !== l || lab[k - w] !== l || lab[k + w] !== l)) D[k] = 0; }
  for (let y = 1; y < h; y++) for (let x = 1; x < w - 1; x++) { const k = y * w + x; D[k] = Math.min(D[k], D[k - 1] + 1, D[k - w] + 1, D[k - w - 1] + 1.4, D[k - w + 1] + 1.4); }
  for (let y = h - 2; y >= 0; y--) for (let x = w - 2; x > 0; x--) { const k = y * w + x; D[k] = Math.min(D[k], D[k + 1] + 1, D[k + w] + 1, D[k + w + 1] + 1.4, D[k + w - 1] + 1.4); }
  out.edge = { D, w, h, k: smp.k };
  return out;
}

// Vier Felder gehören zu einer Seite, wenn ihre Mitten ein 2x2-Raster bilden und jedes Feld
// genau so verzerrt ist wie das Raster. FILL: Kantenlänge eines Felds im Verhältnis zum Raster.
export const FILL = .82;
export function findFaces(p) {
  const out = [], three = [], n = p.length;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) if (b !== a) for (let c = b + 1; c < n; c++) if (c !== a) {
    // a Eckfeld, b und c Nachbarn, d gegenüber
    const u = [p[b].x - p[a].x, p[b].y - p[a].y], v = [p[c].x - p[a].x, p[c].y - p[a].y], ar = Math.abs(u[0] * v[1] - u[1] * v[0]);
    const wk = p[a].weak + p[b].weak + p[c].weak; if (wk > 1) continue;
    const A = Math.max(p[a].area, p[b].area, p[c].area); if (ar < A * .9 || ar > A * 2.4) continue;
    const X = p[a].x + u[0] + v[0], Y = p[a].y + u[1] + v[1], tol = Math.sqrt(ar) * .28;
    // Drei Felder über Eck genügen, falls ein Finger das vierte verdeckt
    {
      const k = FILL * FILL / 12, m = [k * (u[0] ** 2 + v[0] ** 2), k * (u[0] * u[1] + v[0] * v[1]), k * (u[1] ** 2 + v[1] ** 2)], t = m[0] + m[2];
      const e = [p[a], p[b], p[c]].filter(q => !q.weak).map(q => (Math.abs(q.xx - m[0]) + 2 * Math.abs(q.xy - m[1]) + Math.abs(q.yy - m[2])) / t).sort((x, y) => x - y), err = (e[0] + e[1]) / 2 + (e[2] ?? .5) * .2;
      if (err < .45) { const D = { x: X, y: Y }, s = u[0] * v[1] - u[1] * v[0] > 0; three.push({ quad: s ? [p[a], p[b], D, p[c]] : [p[a], p[c], D, p[b]], err: err + .1 }); }
    }
    for (let d = a + 1; d < n; d++) if (d !== b && d !== c && !wk && !p[d].weak && Math.hypot(p[d].x - X, p[d].y - Y) < tol) {
      const U = [(p[b].x - p[a].x + p[d].x - p[c].x) / 2, (p[b].y - p[a].y + p[d].y - p[c].y) / 2], V = [(p[c].x - p[a].x + p[d].x - p[b].x) / 2, (p[c].y - p[a].y + p[d].y - p[b].y) / 2];
      const k = FILL * FILL / 12, m = [k * (U[0] ** 2 + V[0] ** 2), k * (U[0] * U[1] + V[0] * V[1]), k * (U[1] ** 2 + V[1] ** 2)];
      let err = 0; for (const q of [p[a], p[b], p[c], p[d]]) { const t = m[0] + m[2]; err += (Math.abs(q.xx - m[0]) + 2 * Math.abs(q.xy - m[1]) + Math.abs(q.yy - m[2])) / t; }
      err /= 4; if (err > .45) continue;
      // im Uhrzeigersinn: a, b, d, c (oder umgekehrt)
      const s = U[0] * V[1] - U[1] * V[0] > 0, ids = s ? [a, b, d, c] : [a, c, d, b];
      if (Math.min(...ids) === a) out.push({ quad: ids.map(i => p[i]), err });
    }
  }
  const by = (x, y) => x.err - y.err;
  return [...out.sort(by).slice(0, 4), ...three.sort(by).slice(0, out.length ? 3 : 8)];
}
