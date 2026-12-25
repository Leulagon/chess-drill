import json, pathlib, shutil, tempfile, functools, threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright
# Run after `python3 -I tools/offline.py`. The Claude API is a stand-in, so no key or money is used.
ROOT = pathlib.Path(__file__).resolve().parents[2]
work = pathlib.Path(tempfile.mkdtemp()); shutil.copytree(ROOT / 'dist-offline', work / 'chess-drill')
sample = work / 'sample.json'
sample.write_text(json.dumps({'app':'chess-drill','version':1,'at':'2026-12-01T00:00:00Z','progress':{},'logs':{},'notes':{},
    'repertoire':[{'c':'b','m':'e4 c5 Nf3 d6 d4 cxd4'}]}))
H = functools.partial(SimpleHTTPRequestHandler, directory=str(work)); H.func.log_message = lambda *a: None
s = ThreadingHTTPServer(('127.0.0.1', 8773), H); threading.Thread(target=s.serve_forever, daemon=True).start()
seen = []; mode = {'status': 200}
CORS = {'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
def api(route):
    r = route.request
    if r.method == 'OPTIONS': return route.fulfill(status=200, headers=CORS)
    seen.append((r.headers, r.post_data_json))
    body = {'stop_reason':'end_turn','content':[{'type':'thinking','thinking':''},{'type':'text','text':'White takes the centre and opens lines for the queen and bishop.'}]}
    if mode['status'] == 401: body = {'type':'error','error':{'type':'authentication_error','message':'invalid x-api-key'}}
    if mode['status'] == 400: body = {'type':'error','error':{'type':'invalid_request_error','message':'Your credit balance is too low to access the Claude API.'}}
    route.fulfill(status=mode['status'], headers={**CORS,'content-type':'application/json'}, body=json.dumps(body))
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width':375,'height':740}, service_workers='block')
    ctx.route('https://api.anthropic.com/**', api)
    g = ctx.new_page(); errs = []; g.on('pageerror', lambda e: errs.append(str(e))); g.on('dialog', lambda d: d.accept())
    g.goto('http://127.0.0.1:8773/chess-drill/'); g.wait_for_selector('#app:not([hidden])')
    g.set_input_files('#restoreFile', str(sample)); g.wait_for_function("()=>document.getElementById('driveNote').textContent.startsWith('Restored')")
    g.click('#cb')
    def explain():
        g.click('#allBtn'); g.wait_for_function("()=>!document.getElementById('explainBtn').disabled && document.getElementById('explainBtn').textContent.startsWith('Explain ')")
        g.click('#explainBtn')
    def text(t):
        g.wait_for_function("t=>document.getElementById('explainText').textContent.includes(t)", arg=t, timeout=60000); return g.inner_text('#explainText')
    def close(): g.click('#explainBtn'); g.click('#drillStop')
    explain(); print('1', text('API key')); close()
    g.fill('#apiKey', 'nope'); g.click('#keySave'); print('2', g.inner_text('#keyNote'))
    g.fill('#apiKey', 'sk-ant-test-abc123'); g.click('#keySave'); print('3', g.inner_text('#keyNote'), '| entry hidden', not g.is_visible('#apiKey'))
    g.locator('#keyRemove').scroll_into_view_if_needed(); g.screenshot(path=str(work / 'explain-key.png'))
    ctx.set_offline(True); explain(); print('4', text('No connection')); close(); ctx.set_offline(False)
    mode['status'] = 401; explain(); print('5', text('did not accept')); close()
    mode['status'] = 400; explain(); print('6', text('credit')); close()
    mode['status'] = 200; n = len(seen); explain(); print('7', text('takes the centre')); g.wait_for_selector('#editBtn:not([hidden])'); g.screenshot(path=str(work / 'explain-ok.png')); close()
    h, body = seen[-1]
    print('8 request', body['model'], body['max_tokens'], body['output_config'], '| key header', h['x-api-key'][:11], h['anthropic-version'], h['anthropic-dangerous-direct-browser-access'])
    n = len(seen); ctx.set_offline(True); explain(); print('9 offline, saved:', text('takes the centre'), '| new requests', len(seen) - n); close(); ctx.set_offline(False)
    with g.expect_download() as d: g.evaluate('navigator.canShare=undefined'); g.click('#saveFileBtn')
    f = open(d.value.path()).read(); print('10 key in backup:', 'sk-ant' in f, '| explanation in backup:', 'takes the centre' in f)
    g.click('#keyRemove'); print('11', g.inner_text('#keyNote'), '| width', g.evaluate('document.documentElement.scrollWidth'), 'errors', errs); b.close()
s.shutdown()
