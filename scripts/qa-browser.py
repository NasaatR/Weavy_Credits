"""Optional offline integration check: pip install playwright pillow, then set CHROME_BIN.
Use a full Chrome for Testing binary with MV3 support. Only synthetic requests
are fulfilled, in a disposable profile. No real account or generation needed.
"""
import csv
import io
import json
import mimetypes
import os
import tempfile
from pathlib import Path
from datetime import datetime, timezone, timedelta
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops

extension = Path(os.environ.get("EXTENSION_DIR", Path(__file__).resolve().parents[1] / "extension")).resolve()
dest = Path(os.environ.get("QA_DIR", ".cache/browser"))
dest.mkdir(parents=True, exist_ok=True)
errors, pixels, counts = [], {}, []
mock = os.environ.get("MOCK_MV3")=="1"
bridge = '<script type="module" src="/qa-bridge.js"></script>' if mock else ""
ORIGIN = "https://app.weavy.ai"
NOW = datetime.now(timezone.utc)
FILE_ID = '["fixture","demo"]'


def route(r):
    if not mock and r.request.url.startswith("chrome-extension://"):
        return r.continue_()
    if mock and r.request.url.startswith(ORIGIN + '/'):
        from urllib.parse import urlparse
        name=urlparse(r.request.url).path[1:]
        if name=='qa-host':
            return r.fulfill(content_type='text/html',body='<!doctype html>'+bridge)
        if name=='qa-bridge.js':
            return r.fulfill(content_type='application/javascript',body=Path(__file__).with_name(name).read_text())
        asset=(extension/name).resolve()
        if asset.is_relative_to(extension) and asset.is_file():
            body=asset.read_bytes()
            if name.endswith('.html'):
                body=body.replace(b'<head>',b'<head>'+bridge.encode())
            return r.fulfill(content_type=mimetypes.guess_type(name)[0],body=body)
    if r.request.url in [ORIGIN + "/demo", ORIGIN + "/demo?second"]:
        return r.fulfill(content_type="text/html", body="""<!doctype html><meta charset="utf-8">
         <body style="background:#888"><button aria-label="Run for 150 credits">Run</button></body>""" + bridge)
    if r.request.url in [ORIGIN + "/api/live1", ORIGIN + "/api/live2"]:
        seq = r.request.url[-1]
        return r.fulfill(json={"id":"demo","workspaceId":"fixture","name":"Студия · Зимняя серия",
            "edges":[],"nodes":[{"id":"live"+seq,"isModel":True,"data":{"name":"Recraft V3","generations":[
                {"batchId":"private-batch-"+seq,"order":0,"kind":{"id":"private-id-"+seq},
                 "createdAt":datetime.now(timezone.utc).isoformat()}]}}]})
    if r.request.url == ORIGIN + "/api/recipes":
        return r.fulfill(json={"id":"demo","workspaceId":"fixture","name":"Студия · Зимняя серия",
            "edges":[],"nodes":[{"id":"n","isModel":True,"data":{"name":"Recraft V3","generations":[
                {"batchId":"b","order":0,"kind":{"id":"a"},"createdAt":(NOW-timedelta(days=1)).isoformat()}]}}]})
    return r.abort()


def check(page, name, full=False):
    page.wait_for_timeout(300)
    blob = page.screenshot(full_page=full, animations='disabled')
    (dest / (name + ".png")).write_bytes(blob)
    im = Image.open(io.BytesIO(blob)).convert('RGB')
    red, green, blue = im.split()
    mask = ImageChops.lighter(ImageChops.difference(red,green),ImageChops.difference(green,blue))
    non_gray = sum(mask.histogram()[1:])
    # Render a second time with only the three audited functional tokens
    # neutralized. Every chrome pixel must remain grayscale. No area masks.
    if non_gray:
        neutral = page.add_style_tag(content="""
        :root, body, #weavy-credits-extension {
            --cap-ok: #888 !important; --cap-warn: #888 !important; --cap-over: #888 !important;
        }""")
        try:
            gray = Image.open(io.BytesIO(page.screenshot(full_page=full, animations='disabled'))).convert('RGB')
            r, g, b = gray.split()
            leftover = ImageChops.lighter(ImageChops.difference(r,g),ImageChops.difference(g,b))
            if leftover.getbbox():
                gray.save(dest / (name+'-unexpected.png'))
            assert not leftover.getbbox(), (name, 'chrome outside status tokens', leftover.getbbox())
        finally:
            neutral.evaluate('s=>s.remove()')
    pixels[name] = non_gray
    counts.append(im.width*im.height)
    print(name, im.size, "non-gray", non_gray, "bounds", mask.getbbox(), flush=True)
    overflow=page.evaluate("document.documentElement.scrollWidth - innerWidth")
    assert overflow <= 0, (name, overflow)


def rpc(page, msg):
    answer = page.evaluate("m=>chrome.runtime.sendMessage(m)", msg)
    assert isinstance(answer,dict) and 'error' not in answer, answer
    return answer


def shadow_text(cdp):
    def visit(n):
        if n.get('nodeType') == 3:
            yield n['nodeValue']
        for c in n.get('children', []) + n.get('shadowRoots', []):
            yield from visit(c)
    return ' '.join(visit(cdp.send('DOM.getDocument', {'depth':-1,'pierce':True})['root']))


with tempfile.TemporaryDirectory() as profile, sync_playwright() as pw:
    context = pw.chromium.launch_persistent_context(profile,executable_path=os.environ["CHROME_BIN"],
        args=["--disable-lcd-text"] if mock else ["--disable-lcd-text", f"--disable-extensions-except={extension}", f"--load-extension={extension}",
              "--no-first-run", "--disable-background-networking", "--no-default-browser-check"],
        headless=True,viewport={"width":800, "height":600},color_scheme="dark",locale="ru-RU")
    context.set_default_timeout(60000)
    def log_error(e):
        errors.append(str(e.error))
        print('Error', e.error,flush=True)
    context.on("weberror", log_error)
    context.route("**/*",route)
    if mock:
        root=ORIGIN+'/'
        print('Headless shell • mocked Chrome transport, real worker module and IndexedDB')
        host=context.pages[0]
        host.goto(root+'qa-host')
        host.wait_for_function("() => document.title==='Ready'")
    else:
        worker = context.service_workers[0] if context.service_workers else context.wait_for_event("serviceworker")
        root = worker.url.rsplit("/", 1)[0] + "/"
        expected_version = json.loads((Path(__file__).resolve().parents[1] / "package.json").read_text(encoding="utf-8"))["version"]
        assert worker.evaluate("chrome.runtime.getManifest().version") == expected_version
        assert worker.evaluate("chrome.action.getPopup({})") == root+"popup.html"
        worker.evaluate("chrome.storage.session.set({fxLastAttempt: Date.now()})")
    site = context.new_page()
    site.goto(ORIGIN+"/demo")
    site.wait_for_selector("#weavy-credits-extension",state='attached')
    site.evaluate("fetch('/api/recipes').then(r=>r.json())")
    site.wait_for_timeout(650)
    cdp = context.new_cdp_session(site)
    assert "≈ 5 кр." in shadow_text(cdp),shadow_text(cdp)[-500:]
    assert "150 кр." in site.locator('body').inner_text()
    site.locator('button').evaluate("b=>b.setAttribute('aria-label','Generate 2,5 credits')")
    site.get_by_text("≈ 2,5 кр.").wait_for()
    tab = 5 if mock else worker.evaluate("async()=> (await chrome.tabs.query({url:'https://app.weavy.ai/*'}))[0].id")
    panel=context.new_page()
    panel.goto(root+"panel.html?tab="+str(tab))
    panel.locator('.total').wait_for()
    rpc(panel, {"type":"settings","settings":{"fxMode":"manual","theme":"dark"}})
    runs=[]
    for i, amount in enumerate([52,13,31,9,83,27,17,110]):
        runs.append({"workspaceId":"fixture","fileId":"demo","runId":"run"+str(i),"nodeId":"n"+str(i),
             "model":"Recraft V3","nodeName":"Вариант "+str(i+1),"createdAt":(NOW-timedelta(days=i)).isoformat(),
             "status":"completed","resultCount":1,"events":[{"kind":"debit","id":"t"+str(i),"credits":amount}]})
    rpc(panel,{"type":"importRuns","runs":runs})
    rpc(panel,{"type":"budget","files":[FILE_ID],"amount":750})
    panel.wait_for_timeout(650)
    assert "347" in panel.locator('.total').inner_text(),panel.locator('.total').inner_text()
    assert "347" in shadow_text(cdp)
    def resize(w,h):
        panel.set_viewport_size({'width':w,'height':h})
    resize(390,760)
    check(panel,'report-dark')
    check(site,'dock-dark')
    popup=context.new_page()
    popup.set_viewport_size({'width':374,'height':600})
    popup.goto(root+'popup.html')
    popup.locator('#files:not(:disabled)').wait_for()
    if not mock:  # Running popup.html as a separate tab changes the active tab.
        popup.select_option('#files',FILE_ID)
        popup.wait_for_function("() => document.querySelector('#amount').innerText.includes('347')")
    assert popup.locator('#files').input_value()==FILE_ID
    popup.locator('#amount').wait_for()
    assert "347" in popup.inner_text('#amount')
    assert popup.locator(".day-column").count()==7
    check(popup,'popup-dark')
    assert popup.inner_text('#currency').endswith(' ₽')
    # Test the real picker, focus, and copy geometry without writing to the OS clipboard.
    if popup.evaluate("CSS.supports('appearance','base-select')"):
        files=popup.locator('#files')
        assert files.evaluate("s=>getComputedStyle(s).appearance")=='base-select'
        files.click()
        popup.locator('select:open').wait_for()
        assert popup.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD',key:'в',bubbles:true,cancelable:true}))")
        assert popup.locator('#dock').get_attribute('aria-pressed')=='true'
        popup.keyboard.press('Escape')
        popup.locator('select:open').wait_for(state='detached')
    popup.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copied=t},configurable:true})")
    copy=popup.locator('#copy')
    before=copy.bounding_box()
    copy.click()
    copy.locator('.copy-check').wait_for()
    assert popup.evaluate("window.copied.includes('347')")
    assert copy.bounding_box()==before
    check(popup,'popup-copied')
    assert copy.bounding_box()==before
    popup.locator('#settings').hover()
    popup.wait_for_timeout(200)
    assert popup.locator('#settings').evaluate("""b=>{
        const m=new DOMMatrix(getComputedStyle(b).transform);
        return m.a>=1.06 && m.a<=1.12 && m.a===m.d && !m.b && !m.c && !m.e && !m.f;
    }""")
    popup.mouse.move(1,1)
    copy.locator('.copy-check').wait_for(state='detached')
    assert popup.evaluate("document.documentElement.scrollHeight") <= 600
    assert popup.locator("svg.burn-line .burn-dot").count() == 7
    popup.locator(".day-column").last.focus()
    popup.keyboard.press('ArrowLeft')
    assert popup.evaluate("document.activeElement === document.querySelectorAll('.day-column')[5]")
    assert "18 кр." in popup.inner_text('.runway-note'), popup.inner_text('.runway-note')
    check(popup,'spark-focus')
    popup.locator("#theme").focus()
    popup.keyboard.press("Shift+Tab")
    popup.keyboard.press('Tab')
    popup.locator('#theme').click()
    popup.locator('body.light').wait_for()
    check(popup,'popup-light')
    popup.locator('#theme').click()
    popup.wait_for_function("() => document.querySelector('#theme').textContent==='Системная'")
    popup.emulate_media(color_scheme='light',reduced_motion='reduce')
    popup.locator('body.light').wait_for()
    check(popup,'popup-system')
    popup.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD',key:'в',bubbles:true}))")
    popup.locator('#dock[aria-pressed=false]').wait_for()
    popup.keyboard.press('d')
    popup.locator('#dock[aria-pressed=true]').wait_for()
    panel.emulate_media(color_scheme='light',reduced_motion='reduce')
    site.emulate_media(color_scheme='light',reduced_motion='reduce')
    panel.locator('body.light').wait_for()
    check(site,'dock-system')
    for width in [320,460]:
        resize(width,640)
        for view in ['report','catalog','settings','data']:
            panel.locator('[data-view='+view+']').click()
            check(panel,view+'-'+str(width),full=True)
            if view=='report':
                assert panel.locator('.hero .pitch-bar').evaluate(
                    "el=>new Set([...el.querySelectorAll('button')].map(b=>b.offsetTop)).size===1")
                assert panel.locator('#rows .row-overview').first.evaluate(
                    "el=>el.querySelector('button').offsetTop < el.querySelector('.row-meta').offsetTop + el.querySelector('.row-meta').offsetHeight")
    panel.locator('[data-view=settings]').click()
    scale=panel.locator('input[name=panelScale]')
    scale.fill('5,456789')
    scale.press("Enter")
    assert rpc(panel,{"type":"get"})['state']['settings']['panelScale']==5.456789
    panel.locator('input[name=panelScale_slider]').dblclick()
    assert rpc(panel,{"type":"get"})['state']['settings']['panelScale']==1
    panel.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async t=>window.copied=t},configurable:true})")
    copy=panel.get_by_role('button',name='Копировать настройки',exact=True).first
    copy.scroll_into_view_if_needed()
    before=copy.bounding_box(),panel.evaluate('document.body.scrollHeight')
    copy.click()
    copy.locator('.copy-check').wait_for()
    assert (copy.bounding_box(),panel.evaluate('document.body.scrollHeight'))==before
    assert json.loads(panel.evaluate('window.copied'))['general']['panelScale']==1
    assert panel.evaluate("document.getAnimations().length")==0
    # Force the denied-clipboard path without touching the actual system clipboard.
    panel.evaluate("Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})")
    panel.get_by_role('button',name='Копировать настройки',exact=True).first.click()
    fallback=panel.locator('dialog[open] textarea[readonly]')
    snapshot=json.loads(fallback.input_value())
    assert snapshot['general']['panelScale']==1 and snapshot['general']['theme']=='system'
    assert 'runs' not in snapshot and 'position' not in snapshot['general']
    check(panel,'copy-dialog')
    panel.keyboard.press('Escape')
    panel.get_by_role('button',name='Вставить / импорт',exact=True).first.click()
    area=panel.locator('.snapshot-textarea')
    apply=panel.get_by_role('button',name='Применить сейчас',exact=True)
    area.fill('{"general":{"panelScale":false}}')
    assert apply.is_disabled()
    area.fill('{"schemaVersion":1,"product":"weavy-credits","general":{"panelScale":1.125}}')
    assert apply.is_enabled()
    check(panel,'import')
    apply.click()
    area.wait_for(state='detached')
    assert rpc(panel,{"type":"get"})['state']['settings']['panelScale']==1.125
    panel.locator('.color-swatch').first.click()
    check(panel,'popover')
    panel.keyboard.press('Escape')
    panel.keyboard.press('Control+k')
    check(panel,'palette')
    panel.keyboard.press('Escape')
    resize(320,600)
    panel.locator('[data-view=settings]').click()
    panel.evaluate("document.getElementById('message').click()")
    panel.locator('input[name=fontSize]').fill('36')
    panel.locator('input[name=fontSize]').press('Enter')
    assert rpc(panel,{"type":"get"})['state']['settings']['fontSize']==36
    for view in ['settings','report','catalog','data']:
        panel.locator('[data-view='+view+']').click()
        panel.evaluate("scrollTo({top:0,behavior:'instant'})")
        check(panel,'large-'+view)
    rpc(panel,{'type':'settings','settings':{'fontSize':14}})
    unknown={**runs[0], 'fileId':'unpriced','fileName':'Без цены','runId':'gap','model':'unlisted fixture','events':[]}
    rpc(panel,{'type':'importRuns','runs':[unknown]})
    popup.wait_for_function("() => document.querySelectorAll('#files option').length>=2 && [...document.querySelectorAll('#files option')].some(o=>o.value.includes('unpriced'))")
    popup.select_option('#files','["fixture","unpriced"]')
    popup.wait_for_function("() => document.querySelector('#basis').innerText.includes('неизвестен')")
    assert '—' in popup.inner_text('#amount') and not popup.inner_text('#currency')
    check(popup,'unpriced')
    # Round 2. Inspect real Blob downloads in both surfaces, including
    # keyboard activation with a non-Latin key on the same physical key.
    def export(page, ext, *, keyboard=False, selector=""):
        page.wait_for_timeout(250)
        with page.expect_download(timeout=60000) as pending:
            if keyboard:
                code, key = {'md':('KeyM','ь'),'csv':('KeyX','ч'),'json':('KeyJ','о')}[ext]
                page.evaluate("([code,key])=>document.body.dispatchEvent(new KeyboardEvent('keydown',{code,key,bubbles:true,cancelable:true}))", [code,key])
            else:
                page.locator(selector+'[data-report-action='+ext+']').click()
        dl=pending.value
        assert dl.suggested_filename=='weavy-credits-pitch.'+ext
        raw=dl.path().read_bytes()
        content=raw.decode('utf-8-sig')
        assert not any(t in content for t in ['Зимняя серия','fixture','private-','demo','Вариант','nodeId','token','http'])
        if ext=='json':
            result=json.loads(content)
            assert result['schema']=='weavy-credits-pitch' and result['schemaVersion']==1
            return result
        if ext=='csv':
            assert raw.startswith(b'\xef\xbb\xbf') and b'\r\n' in raw
            data=list(csv.DictReader(io.StringIO(content)))
            assert data[-1]['Модель']=='Итого'
            return data[-1]
        assert '**Итого**' in content
        return content

    popup.select_option('#files',FILE_ID)
    popup.wait_for_function("() => document.querySelector('#amount').innerText.includes('347')")
    assert '**347**' in export(popup,'md',keyboard=True)
    assert export(popup,'json',keyboard=True)['total']['credits']=='347'
    panel.locator('[data-view=report]').click()
    assert export(panel,'json')['total']['credits']=='347'
    total=export(panel,'csv')
    assert (total['Итого, кр.'],total['USD'],total['RUB'])==('347','2.89','243.18'),total
    panel.locator('[data-period-id="7d"]').click()
    assert export(panel,'csv',keyboard=True)['Итого, кр.']=='237'
    panel.locator('[data-period-id="all"]').click()
    popup.locator('[data-report-action=session]').click()
    popup.locator('#empty').wait_for()
    check(popup,'session-empty')
    second=context.new_page()
    second.goto(ORIGIN+'/demo?second')
    second.wait_for_selector("#weavy-credits-extension",state='attached')
    second.wait_for_timeout(500)
    for i, current in enumerate([site,second],start=1):
        current.evaluate("i=>fetch('/api/live'+i).then(r=>r.json())",i)
        current.wait_for_timeout(600)
    popup.wait_for_function("() => document.querySelector('#amount').innerText.includes('10')")
    assert popup.locator('.session-trend svg circle').count()==1
    check(popup,'session-live')
    panel.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyE',key:'у',bubbles:true}))")
    panel.locator('.session-detail summary').click()
    assert panel.locator('.session-line').count()==2
    assert '10' in panel.locator('.total').inner_text()
    resize(320,680)
    check(panel,'session-tabs',full=True)
    assert '**10**' in export(panel,'md')
    panel.locator('[data-report-action=tab]').click()
    assert '5' in panel.locator('.total').inner_text()
    check(panel,'tab-only')
    assert export(panel,'csv')['Итого, кр.']=='5'
    if mock:
        popup.locator('[data-report-action=tab]').click()
        popup.wait_for_function("() => document.querySelector('#amount').innerText.includes('5')")
        assert export(popup,'csv')['Итого, кр.']=='5'
        check(popup,'popup-tab')
    popup.locator('#quick-settings').click()
    dialog=popup.locator('.quick-dialog')
    exact=dialog.locator('[name=panelScale]')
    exact.fill('3,14159265')
    exact.press("Enter")
    dialog.get_by_text('Масштаб сохранён').wait_for()
    assert rpc(panel,{"type":"get"})['state']['settings']['panelScale']==3.14159265
    check(popup,'quick-settings')
    dialog.locator('[name=panelScale_slider]').dblclick()
    popup.wait_for_function("() => document.querySelector('[name=panelScale]').value==='1'")
    assert rpc(panel,{"type":"get"})['state']['settings']['panelScale']==1
    popup.evaluate("Object.defineProperty(navigator,'clipboard',{value:undefined,configurable:true})")
    dialog.get_by_text('Копировать настройки',exact=True).click()
    text=popup.locator('.diagnostics-dialog textarea')
    assert json.loads(text.input_value())['general']['panelScale']==1
    check(popup,'quick-copy')
    popup.keyboard.press('Escape')
    dialog.get_by_text('Вставить / импорт',exact=True).click()
    area=popup.locator('.snapshot-textarea')
    area.fill('{"schemaVersion":1,"product":"weavy-credits","general":{"panelScale":1.125,"showRub":false}}')
    check(popup,'quick-import')
    popup.get_by_text('Применить сейчас',exact=True).click()
    area.wait_for(state='detached')
    assert exact.input_value()=='1.125'
    assert rpc(panel,{"type":"get"})['state']['settings']['showRub'] is False
    popup.keyboard.press('Escape')
    panel.locator('[data-view=catalog]').click()
    card=panel.locator('.estimator-card')
    if card.evaluate("d=>d.open"): card.locator('summary').first.click()
    panel.evaluate("document.activeElement?.blur?.(); document.dispatchEvent(new KeyboardEvent('keydown',{code:'Slash',key:'.',bubbles:true,cancelable:true}))")
    assert panel.evaluate("document.activeElement?.getAttribute?.('name')")=='catalogBrowse'
    if not card.evaluate("d=>d.open"): card.locator('summary').first.click()
    card.get_by_text('Раскадровка (12 кадр.)',exact=True).click()
    total=export(panel,'csv',selector='.estimator-plan-list ')
    assert total['Запуски']=='12' and total['Срез']=='План до запуска'
    assert export(panel,'json',selector='.estimator-plan-list ')['kind']=='plan'
    check(panel,'plan-export',full=True)
    panel.locator('[data-view=settings]').click()
    panel.locator('#dock-appearance .color-swatch').first.click()
    panel.locator('.color-popover .mini-pill').nth(1).focus()
    panel.keyboard.press('1')
    assert panel.evaluate("document.querySelector('button[data-view][aria-current=page]')?.dataset?.view")=='settings'
    assert panel.evaluate("Boolean(document.querySelector('.color-popover:not([hidden])'))")
    panel.keyboard.press('Escape')
    panel.evaluate("document.body.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyI',key:'ш',bubbles:true}))")
    panel.locator('.snapshot-textarea').wait_for()
    panel.keyboard.press('Escape')
    assert popup.evaluate("document.getAnimations().length")==0
    assert panel.evaluate("document.getAnimations().length")==0
    second.close()
    site.evaluate("history.pushState(null,'','/different')")
    site.wait_for_timeout(1200)
    assert "347" not in shadow_text(cdp) and "357" not in shadow_text(cdp)
    context.close()
    print("screens",len(pixels),"pixels",sum(counts),"non-gray",sum(pixels.values()),"errors",errors)
    assert not errors
    assert pixels['popup-dark'] > 0 and pixels['report-dark'] > 0

