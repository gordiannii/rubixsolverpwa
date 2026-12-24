"""Spielt den ganzen Ablauf im Browser durch, mit einer künstlichen Kamera.
   python3 test/e2e.py [Ordner für Bildschirmfotos]"""
import sys, subprocess, time, os
from playwright.sync_api import sync_playwright
out = sys.argv[1] if len(sys.argv) > 1 else '/tmp'
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8123', '-d', root], stderr=subprocess.DEVNULL); time.sleep(1)
CAM = """async () => {
  const C = await import('/js/cube.js'), V = await import('/js/vision.js'), D = await import('/js/draw.js'), P = await import('/js/pose.js');
  const cv = document.createElement('canvas'); cv.width = 720; cv.height = 960; const g = cv.getContext('2d');
  let st = C.SOLVED; for (const n of ["R","U2","F'","R2","U","F","R'","U"]) st = C.applyMove(st, C.MOVES.find(m => m.name === n));
  const fake = window.fake = { st, flip: false, mv: 1, C, blank: false, R: null, V, P };
  setInterval(() => {
    const t = performance.now() / 900, w = fake.mv;
    const gr = g.createLinearGradient(0, 0, 720, 960); gr.addColorStop(0, '#b9a78c'); gr.addColorStop(1, '#7d6a55'); g.fillStyle = gr; g.fillRect(0, 0, 720, 960);
    g.fillStyle = '#d8d2c4'; g.fillRect(60, 700, 300, 200);
    if (fake.blank) return;
    if (fake.R) { D.drawCube(g, V.projectR([360 + 30 * Math.sin(t), 480 + 20 * Math.cos(t), Math.log(165)], fake.R, { w: 720, h: 960, f: 800 }), fake.st); return; }
    const s = fake.flip ? C.STICKERS.map((_, v) => v < 12 ? fake.st[V.LAYOUTS[1][12 + v]] : 0) : fake.st;
    D.drawCube(g, V.projector([360 + 40 * Math.sin(t) * w, 480 + 30 * Math.cos(t * .8) * w, Math.log(170), .12 * Math.sin(t * .7) * w, .15 * Math.cos(t * .5) * w, .1 * Math.sin(t * .3) * w], { w: 720, h: 960, f: 800 }), s);
  }, 33);
  // Kamera mit einstellbarem Licht nachahmen
  navigator.mediaDevices.getUserMedia = async () => { const m = cv.captureStream(30), t = m.getVideoTracks()[0], set = { exposureMode: 'continuous', whiteBalanceMode: 'continuous', exposureTime: 200, iso: 400, colorTemperature: 4000 };
    t.getCapabilities = () => ({ exposureMode: ['continuous', 'manual'], whiteBalanceMode: ['continuous', 'manual'], exposureTime: { min: 1, max: 1000 }, iso: { min: 50, max: 3200 }, colorTemperature: { min: 2000, max: 8000 } });
    t.getSettings = () => ({ ...set }); t.applyConstraints = async c => { for (const a of c.advanced) Object.assign(set, a); }; return m; };
}"""
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 390, 'height': 780}, device_scale_factor=2)
    errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto('http://localhost:8123/'); pg.evaluate(CAM); pg.wait_for_timeout(500)
    shot = lambda n: pg.screenshot(path=f'{out}/{n}.png')
    act = lambda a: pg.click(f'[data-act={a}]')
    shot('1-start')
    # Live-Scan: Würfel dreht sich über alle Seiten
    pg.evaluate("()=>{ fake.R = fake.V.rot([.05,.05,.03]); }"); act('scan'); pg.wait_for_timeout(1500); shot('2a-live'); [(pg.evaluate('fake.R = fake.V.mul(fake.V.rot([.09,.03,0]), fake.R)'), pg.wait_for_timeout(120)) for _ in range(9)]; pg.wait_for_timeout(700); shot('2a2-schief'); [(pg.evaluate('fake.R = fake.V.mul(fake.V.rot([-.09,-.03,0]), fake.R)'), pg.wait_for_timeout(120)) for _ in range(9)]; pg.wait_for_timeout(500)
    pg.evaluate('''async () => { const V = fake.V, wait = ms => new Promise(r => setTimeout(r, ms));
      for (const [ax, deg] of [[1,-90],[1,-90],[1,-90],[0,90],[0,-90],[0,-90]]) { for (let i = 0; i < 30; i++) { const d=[0,0,0]; d[ax]=deg/30*Math.PI/180; fake.R = V.mul(V.rot(d), fake.R); await wait(60); if (ax===1 && deg<0 && i===14 && !window.mid) { window.mid = 1; await wait(300); } } await wait(700); if (!document.querySelector('#livehead')) break; } }''')
    pg.wait_for_selector('[data-act=solve]', timeout=5000); shot('2b-ergebnis')
    assert pg.evaluate("()=>true") and pg.is_enabled('[data-act=solve]'), pg.inner_text('#panel')
    act('debug'); pg.wait_for_timeout(300); shot('2d-debug'); print([l for l in pg.inner_text('#debug pre').split(chr(10)) if 'Belichtung' in l or 'Abstand' in l]); pg.click('#dbgclose'); act('faces'); pg.wait_for_timeout(300); shot('2c-seite'); act('overview')
    pg.evaluate('fake.R=null'); act('solve'); pg.wait_for_function("document.querySelector('#status').textContent==='Würfel erkannt'", timeout=9000); print('Live-Scan passt zum Würfel')
    act('scan'); pg.wait_for_timeout(300); act('photos'); pg.wait_for_timeout(700); shot('2-scan')
    act('snap'); pg.wait_for_selector('[data-act=accept]'); pg.wait_for_timeout(200); shot('3-rahmen')
    act('accept'); pg.evaluate('fake.flip=true'); pg.wait_for_timeout(900); shot('4-scan2')
    act('snap'); pg.wait_for_selector('[data-act=accept]'); pg.wait_for_timeout(200); shot('5-rahmen2')
    act('accept'); pg.wait_for_timeout(200); shot('6-farben')
    assert pg.is_enabled('[data-act=solve]'), pg.inner_text('#panel')
    # Zwei Farben von Hand vertauschen, muss auffallen, dann zurück (zweites Foto ist hier absichtlich anders gekippt)
    act('faces'); pg.wait_for_timeout(200); act('nextside'); pg.wait_for_timeout(200); box = pg.locator('#view').bounding_box()
    pg.mouse.click(box['width'] * .33, box['height'] * .33); on = pg.locator('.palette .on').get_attribute('data-c')
    pg.click('[data-c="0"]' if on != '0' else '[data-c="1"]'); pg.wait_for_timeout(200); shot('6b-seite'); act('overview'); pg.wait_for_timeout(200); shot('6c-problem')
    assert not pg.is_enabled('[data-act=solve]')
    act('faces'); act('nextside'); pg.mouse.click(box['width'] * .33, box['height'] * .33); pg.click(f'[data-c="{on}"]'); act('overview')
    assert pg.is_enabled('[data-act=solve]')
    pg.evaluate('fake.flip=false'); act('solve'); pg.wait_for_timeout(1800); shot('7-hinweis'); pg.wait_for_timeout(1300); shot('7b-hinweis')
    n = 0; ADAPT = "document.querySelector('#status').textContent.includes('neu berechnet')"
    turn = lambda name: pg.evaluate('n=>{fake.st=fake.C.applyMove(fake.st,fake.C.MOVES.find(m=>m.name===n))}', name)
    # Wie ein Mensch: die Seite drehen, auf der der Pfeil im Bild liegt
    look = lambda name: print('  gedreht:', pg.evaluate('''() => { const { pose, move } = cubeTest(), C = fake.C, V = fake.V, n = C.FACES[move.face];
      const cam = pose.R.map(r => r[0]*n[0]+r[1]*n[1]+r[2]*n[2]), own = [0,1,2].map(i => Math.round(V.R0[0][i]*cam[0]+V.R0[1][i]*cam[1]+V.R0[2][i]*cam[2]));
      const face = C.FACE_NAMES.find(f => C.FACES[f].every((v, i) => v === own[i] + 0)); fake.st = C.moveSource(face, move.turns).map(i => fake.st[i]); return face + ' ' + move.turns + (cam[2] > 0 ? '' : ' UNSICHTBAR'); }'''), 'Plan', name)
    while pg.locator('.steps li.now').count():
        pg.wait_for_timeout(900)
        name = pg.inner_text('.steps li.now')
        if n == 1: # absichtlich falsch herum gedreht
            turn(name[0] + {'': "'", "'": '', '2': ''}[name[1:]]); pg.wait_for_function(ADAPT, timeout=12000); print('falsche Drehung bemerkt'); shot('8b-neu'); name = pg.inner_text('.steps li.now')
        if n == 3: # Würfel anders in die Hand genommen
            pg.evaluate('()=>{const m=fake.P.SYM[13].map,o=Array(24);m.forEach((j,i)=>{o[j]=fake.st[i]});fake.st=o}'); pg.wait_for_timeout(3000); print('nach Umgreifen weiter'); name = pg.inner_text('.steps li.now')
        look(name)
        pg.wait_for_function("document.querySelector('#status').textContent==='Zug erkannt'", timeout=9000); print(name, 'erkannt')
        if n == 0: shot('8-erkannt')
        if n == 2: act('debug'); pg.wait_for_timeout(200); shot('14-debug'); pg.click('#dbgclose')
        act('next'); n += 1; pg.wait_for_timeout(700)
        if n == 2:
            act('toggle'); pg.wait_for_timeout(5000); shot('9-modell'); st = lambda: pg.inner_text('#status')
            assert st() == 'So halten', st() # dreht nicht von selbst
            bb = pg.locator('#view').bounding_box(); pg.mouse.click(bb['width'] / 2, bb['height'] / 2); pg.wait_for_timeout(1400); assert st() == 'Diese Seite drehen', st(); shot('9b-dreht')
            pg.wait_for_timeout(4000); assert st() == 'So sieht es danach aus', st(); shot('9c-danach'); act('play'); pg.wait_for_timeout(200); assert st() == 'So halten', st(); print('Drehung nur auf Tippen')
            act('toggle'); pg.wait_for_timeout(1200)
            pg.evaluate('fake.blank=true'); pg.wait_for_timeout(1500); shot('10-verloren'); pg.evaluate('fake.blank=false'); pg.wait_for_timeout(1500)
        if n == 4: # Handy weggelegt: feste Haltung, Plan bleibt
            plan = pg.inner_text('.steps'); pg.evaluate('fake.blank=true'); pg.wait_for_timeout(4500); shot('15-weggelegt')
            assert pg.inner_text('#status') == 'So halten', pg.inner_text('#status'); assert plan == pg.inner_text('.steps')
            pg.evaluate('fake.blank=false'); pg.wait_for_timeout(1500); print('Handy weggelegt und zurück')
        assert n < 30
    act('debug'); print(pg.inner_text('#debug pre')); pg.click('#dbgclose'); shot('11-fertig'); assert pg.evaluate('fake.C.isSolved(fake.st)'); assert pg.inner_text('h2').startswith('Gelöst')
    act('scan'); pg.wait_for_timeout(300); act('home'); act('manual'); pg.wait_for_timeout(200); shot('12-hand')
    lab = [3, 1, 3, 0, 1, 1, 0, 1, 2, 2, 2, 2]
    for c in lab: pg.click(f'[data-c="{c}"]')
    pg.wait_for_timeout(200); shot('12b-hand')
    pg.set_viewport_size({'width': 780, 'height': 390}); pg.wait_for_timeout(300); shot('13-quer')
    pg.evaluate('navigator.serviceWorker.ready'); pg.wait_for_timeout(800); srv.kill(); srv.wait()
    pg.reload(); pg.wait_for_timeout(500); assert pg.inner_text('h1') == 'Zwei mal Zwei'; print('startet offline')
    print('gelöst,', n, 'Züge; Fehler:', errs); b.close()
srv.kill()
