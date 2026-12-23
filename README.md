# Zwei mal Zwei

PWA, die einen 2×2-Zauberwürfel mit der Handykamera löst: zwei Fotos, dann Zug für Zug ein Drehpfeil direkt auf dem Würfel im Kamerabild.

## Ablauf

1. **Scannen:** Eine Seite gerade in die Kamera halten, dann den Würfel langsam drehen. Ein 3D-Modell rastet an den schwarzen Kanten ein und folgt ihm. Farben zählen nur, wenn eine Seite gerade zur Kamera zeigt.
2. **Farben prüfen:** Seite für Seite liegt die erkannte Farbe auf dem eigenen Foto, falsche Felder antippen und Farbe wählen. Unmögliche Kombinationen meldet die App.
3. **Lösen:** „Nächster Hinweis“ schaltet jeweils den nächsten Zug frei. Hat die Kamera den Zug erkannt, wird der Knopf grün. Bei falscher Drehung oder Umgreifen rechnet die App von der echten Stellung aus neu.

Der Scan braucht schwarze Kanten zwischen den Feldern. Für Würfel ohne solche Kanten gibt es den Weg über zwei Fotos.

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
| `js/scan.js` | Live-Scan: Modell an schwarze Kanten einpassen (Gauß-Newton), Seiten erfassen |
| `js/draw.js` | Würfel, Rahmen und Drehpfeil zeichnen |
| `js/app.js` | Ablauf und Bedienung |

Der Löser dreht nur oben, links und rechts (U, F, R). Die Ecke hinten unten bleibt liegen, deshalb muss man den Würfel nie umgreifen.

## Tests

```
npm test                    # Löser und Farbzuordnung
node test/scan.test.mjs     # Live-Scan mit simuliertem Drehen, Fingern und Rauschen
node test/vision.test.mjs   # Bilderkennung mit künstlichen Bildern
python3 test/e2e.py         # ganzer Ablauf im Browser (Playwright)
```

Schrift: Rubik, SIL Open Font License (`fonts/LICENSE-Rubik.txt`).
