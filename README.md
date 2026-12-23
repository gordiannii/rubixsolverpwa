# Zwei mal Zwei

PWA, die einen 2×2-Zauberwürfel mit der Handykamera löst: zwei Fotos, dann Zug für Zug ein Drehpfeil direkt auf dem Würfel im Kamerabild.

## Ablauf

1. **Foto 1:** Eine Ecke zeigt zur Kamera, drei Seiten sind sichtbar. Die App passt den Rahmen selbst ein, die Eckpunkte lassen sich nachziehen.
2. **Foto 2:** Würfel halb nach hinten kippen und die gegenüberliegende Ecke aufnehmen.
3. **Farben prüfen:** Seite für Seite liegt die erkannte Farbe auf dem eigenen Foto, falsche Felder antippen und Farbe wählen. Unmögliche Farbkombinationen meldet die App.
4. **Lösen:** „Nächster Hinweis“ schaltet jeweils den nächsten Zug frei. Hat die Kamera den Zug erkannt, wird der Knopf grün.

Ohne Kamera gehen auch vorhandene Fotos, Farbeingabe von Hand und ein 3D-Modell statt Kamerabild. Alles läuft auf dem Gerät, es werden keine Bilder übertragen.

## Veröffentlichen

Kein Build nötig, der Ordner ist die App. Die Kamera braucht HTTPS.

- **GitHub Pages:** Settings → Pages → Deploy from a branch → `main`, `/ (root)`
- **Eigener Server:** Ordner in das Webverzeichnis kopieren

Nach Änderungen in `sw.js` die Nummer in `CACHE` erhöhen, sonst bleibt die alte Version installiert.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `js/cube.js` | Würfelmodell, Farbzuordnung, Löser (IDA*, immer kürzeste Lösung) |
| `js/vision.js` | Rahmen einpassen, Farben messen, Würfel im Video verfolgen |
| `js/draw.js` | Würfel, Rahmen und Drehpfeil zeichnen |
| `js/app.js` | Ablauf und Bedienung |

Der Löser dreht nur oben, links und rechts (U, F, R). Die Ecke hinten unten bleibt liegen, deshalb muss man den Würfel nie umgreifen.

## Tests

```
npm test                    # Löser und Farbzuordnung
node test/vision.test.mjs   # Bilderkennung mit künstlichen Bildern
python3 test/e2e.py         # ganzer Ablauf im Browser (Playwright)
```

Schrift: Rubik, SIL Open Font License (`fonts/LICENSE-Rubik.txt`).
