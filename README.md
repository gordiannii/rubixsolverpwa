# Zwei mal Zwei

PWA, die einen 2×2-Zauberwürfel mit der Handykamera löst: zwei Fotos, dann Zug für Zug ein Drehpfeil direkt auf dem Würfel im Kamerabild.

## Ablauf

1. **Scannen:** Mit dem Handy um den Würfel herumgehen oder ihn vor der Kamera drehen. Die App findet die farbigen Felder, berechnet daraus die Lage des Würfels und folgt ihm. Verdecken Finger einzelne Felder, reichen die übrigen. Das Tracking läuft bei jedem Winkel, Farben werden aber nur gemessen, wenn eine Seite höchstens 18° gekippt ist (Wasserwaage auf der Seite). Belichtung und Weißabgleich werden vor der ersten Messung eingefroren, wenn das Gerät es erlaubt. Die erkannten Farben erscheinen auf dem Würfel und werden nach jeder Messung neu zugeordnet: Gesucht wird der echte Würfel, der am besten zu allen Messwerten passt, mit eigener Helligkeit und eigenem Farbstich je Seite. Fünf Seiten genügen, die sechste wird berechnet.
2. **Farben prüfen:** Seite für Seite liegt die erkannte Farbe auf dem eigenen Foto, falsche Felder antippen und Farbe wählen. Unmögliche Kombinationen meldet die App.
3. **Lösen:** „Nächster Hinweis“ schaltet jeweils den nächsten Zug frei. Hat die Kamera den Zug erkannt, wird der Knopf grün. Bei falscher Drehung oder Umgreifen rechnet die App von der echten Stellung aus neu.

Der Scan braucht einen dunklen Rand um die Felder. Für Würfel ohne diesen Rand gibt es den Weg über zwei Fotos.

Mit Kamera darf man den Würfel beliebig halten, der Plan folgt dem Blickwinkel. Ohne Kamera (oder wenn das Handy weggelegt wird) gilt eine feste Haltung über alle Züge: vorne, oben und rechts wie im gezeigten Modell.

Ohne Kamera gehen auch vorhandene Fotos, Farbeingabe von Hand und ein 3D-Modell statt Kamerabild. Alles läuft auf dem Gerät, es werden keine Bilder übertragen.

## Veröffentlichen

Kein Build nötig, der Ordner ist die App. Die Kamera braucht HTTPS.

- **GitHub Pages:** Settings → Pages → Deploy from a branch → `main`, `/ (root)`
- **Eigener Server:** Ordner in das Webverzeichnis kopieren

Nach Änderungen die Nummer in `CACHE` (`sw.js`) und `VERSION` (`js/debug.js`) erhöhen. Offene Apps laden sich dann selbst neu.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `js/cube.js` | Würfelmodell, Farbzuordnung, Löser (IDA*, immer kürzeste Lösung) |
| `js/detect.js` | Farbige Felder und 2×2-Seiten im Bild finden |
| `js/pose.js` | Würfellage aus Feldern und Kanten berechnen |
| `js/vision.js` | Projektion, Farbmessung, Reserve für Fotos |
| `js/scan.js` | Live-Scan (Seiten lernen und wiedererkennen) und Abgleich beim Lösen |
| `js/debug.js` | Protokoll und Debug-Anzeige |
| `js/draw.js` | Würfel, Rahmen und Drehpfeil zeichnen |
| `js/app.js` | Ablauf und Bedienung |

Der Löser dreht nur oben, links und rechts (U, F, R). Die Ecke hinten unten bleibt liegen, deshalb muss man den Würfel nie umgreifen.

## Debug

Der Knopf „Debug“ (Farbübersicht, Lösen, Ende) zeigt je Seite Foto und erkannte Farbe, den Plan mit allen Zwischenstellungen und ein Protokoll. „Text kopieren“ legt alles in die Zwischenablage.

## Tests

```
npm test                    # Löser und Farbzuordnung
node test/scan.test.mjs     # Live-Scan mit simuliertem Drehen, Fingern und Rauschen
node test/vision.test.mjs   # Bilderkennung mit künstlichen Bildern
python3 test/e2e.py         # ganzer Ablauf im Browser (Playwright)
```

Schrift: Rubik, SIL Open Font License (`fonts/LICENSE-Rubik.txt`).
