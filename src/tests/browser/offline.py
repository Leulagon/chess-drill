import functools, json, pathlib, shutil, tempfile, threading, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

# Run after `python3 -I tools/offline.py`. Serves the build under /chess-drill/, as GitHub Pages does.
ROOT = pathlib.Path(__file__).resolve().parents[2]
work = pathlib.Path(tempfile.mkdtemp())
shutil.copytree(ROOT / 'dist-offline', work / 'chess-drill')
sample_path = work / 'sample-backup.json'
sample_path.write_text(json.dumps({'app': 'chess-drill', 'version': 1, 'at': '2026-12-01T00:00:00Z', 'progress': {}, 'logs': {}, 'notes': {},
    'repertoire': [{'c': 'w', 'm': 'e4 e5 Nf3 Nc6 Bb5'}, {'c': 'w', 'm': 'e4 c5 Nf3 d6 d4'}, {'c': 'b', 'm': 'e4 c5'}]}))
H=functools.partial(SimpleHTTPRequestHandler,directory=str(work))
H.func.log_message=lambda *a:None
H.func.extensions_map['.mjs']='text/javascript'
s=ThreadingHTTPServer(('127.0.0.1',8770),H); threading.Thread(target=s.serve_forever,daemon=True).start()
engine='chromium'
with sync_playwright() as p:
    b=getattr(p,engine).launch(); ctx=b.new_context(viewport={'width':375,'height':740}); g=ctx.new_page(); errs=[]
    g.on('pageerror',lambda e:errs.append(str(e))); g.on('console',lambda m:m.type in('error','warning') and errs.append(m.text))
    g.on('dialog',lambda d:d.accept())
    g.goto('http://127.0.0.1:8770/chess-drill/')
    g.wait_for_function("()=>document.getElementById('offlineNote').textContent.startsWith('Ready')",timeout=60000); print('ready')
    s.shutdown(); s.server_close(); ctx.set_offline(True)
    g.reload(); g.wait_for_selector('#app:not([hidden])'); print('opened with no network; seed button hidden',not g.is_visible('#seedBtn'))
    print('drive heading:',g.inner_text('#driveTitle'))
    g.set_input_files('#restoreFile',str(sample_path)); g.wait_for_function("()=>document.getElementById('driveNote').textContent"); print(g.inner_text('#driveNote'))
    g.screenshot(path=str(work/'offline.png'),full_page=True)
    g.click('#tab-add'); g.fill('#movesText','1. e4 e5 2. Nf3 d6 3. Bc4'); g.click('#genBtn'); g.wait_for_selector('#genResults button',timeout=240000)
    t=g.inner_text('#genResults'); print('generate: maia' , 'Maia 20%' in t or 'Maia ' in t, 'failed' if 'could not load' in t else 'ok')
    with g.expect_download() as d: (g.evaluate('navigator.canShare=undefined'), g.click('#saveFileBtn'))
    print('backup file:',d.value.suggested_filename)
    g.click('#tab-drill'); g.click('#allBtn'); time.sleep(1.5)
    g.click('#engineBtn'); g.wait_for_function("()=>document.querySelector('#engineLines').children.length>0",timeout=30000); print('stockfish ok'); g.click('#engineBtn')
    g.click('#explainBtn') if g.is_enabled('#explainBtn') else None; time.sleep(.5); print('explain:',g.inner_text('#explain') if g.is_visible('#explain') else '(no move yet)')
    g.reload(); g.wait_for_selector('#app:not([hidden])'); print('kept after reopen:',g.inner_text('#message'))
    print('width',g.evaluate('document.documentElement.scrollWidth')); print('errors',errs); b.close()
