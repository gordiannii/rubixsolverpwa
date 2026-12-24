// Protokoll und Debug-Ansicht: was wurde erkannt, was wurde geplant, was ist passiert.
import { STICKERS, FACES, FACE_NAMES, COLORS, stickerAt } from './cube.js';
export const VERSION = '11';
const LETTER = ['W', 'G', 'R', 'Y', 'B', 'O'];
// Felder einer Seite von außen gesehen: links oben, rechts oben, links unten, rechts unten
const UP = { U: [0, 0, -1], D: [0, 0, 1] };
export const VIEW = FACE_NAMES.map(f => {
  const n = FACES[f], u = UP[f] ?? [0, 1, 0], r = [u[1] * n[2] - u[2] * n[1], u[2] * n[0] - u[0] * n[2], u[0] * n[1] - u[1] * n[0]];
  return [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, y]) => stickerAt([0, 1, 2].map(i => n[i] + r[i] * x + u[i] * y), n));
});
export const sides = st => FACE_NAMES.map((f, i) => `${f}:${VIEW[i].map(k => LETTER[st[k]] ?? '-').join('')}`).join(' ');

let events = [], start = 0;
export const log = {
  reset() { events = []; start = Date.now(); },
  add(text) { if (!start) start = Date.now(); events.push(`${((Date.now() - start) / 1000).toFixed(1)}s ${text}`); if (events.length > 400) events.splice(200, 1); },
  get events() { return events; },
};
export function report({ scanned, lab, pics, moves, states, step }) {
  const out = [`Zwei mal Zwei, Version ${VERSION}, ${new Date().toLocaleString('de-DE')}`, navigator.userAgent, ''];
  out.push('Je Seite: oben links, oben rechts, unten links, unten rechts');
  if (scanned) out.push('Scan:        ' + sides(scanned));
  out.push('Nach Prüfung: ' + sides(lab));
  if (pics) pics.forEach((q, f) => out.push(q ? `${FACE_NAMES[f]} gemessen${q.tilt == null ? '' : ` (${q.tilt.toFixed(0)}° gekippt)`}: ${VIEW[f].map(k => q.rgb[k % 4] ? '(' + q.rgb[k % 4].map(v => Math.round(v)).join(',') + ')' : '(verdeckt)').join(' ')}` : `${FACE_NAMES[f]} nicht gesehen, berechnet`));
  if (moves.length) { out.push('', 'Aktueller Plan: ' + moves.map(m => m.name).join(' ') + ` (bei Zug ${step + 1})`); states.forEach((s, i) => out.push(`${i ? 'nach ' + moves[i - 1].name.padEnd(2) : 'Start  '} ${sides(s)}`)); }
  out.push('', 'Ablauf:', ...events);
  return out.join('\n');
}
// Sechs Seiten als Bild neben erkannter Farbe
export function sideRows(lab, pics, crop) {
  return FACE_NAMES.map((f, i) => {
    const row = document.createElement('div'); row.className = 'dbgside';
    const name = document.createElement('b'); name.textContent = f; row.append(name);
    const cv = document.createElement('canvas'); cv.width = cv.height = 132; const g = cv.getContext('2d');
    if (pics?.[i]?.img) crop(g, i, 132, VIEW[i]); else { g.fillStyle = '#c3c7cf'; g.fillRect(0, 0, 132, 132); g.fillStyle = '#17181b'; g.font = '500 16px Rubik, sans-serif'; g.textAlign = 'center'; g.fillText(pics ? 'berechnet' : 'kein Foto', 66, 71); }
    row.append(cv);
    const net = document.createElement('div'); net.className = 'dbgnet';
    for (const k of VIEW[i]) { const c = document.createElement('span'); c.style.background = COLORS[lab[k]]?.hex ?? '#8b8f98'; c.style.color = [0, 3, 5].includes(lab[k]) ? '#17181b' : '#fff'; c.textContent = LETTER[lab[k]] ?? '?'; net.append(c); }
    row.append(net); return row;
  });
}
