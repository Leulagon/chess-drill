import functools, json, pathlib, shutil, tempfile, threading, time
from urllib.parse import urlparse, parse_qs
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
s=ThreadingHTTPServer(('127.0.0.1',8771),H); threading.Thread(target=s.serve_forever,daemon=True).start()
APP='http://127.0.0.1:8771/chess-drill/'
files={}; n=[0]; cfg={'foreignRefuses':False,'expired':False,'badState':False,'partial':False}
def add(name,folder=False,parents=(),mine=True,text='',at=None):
    n[0]+=1; i='f%d'%n[0]
    files[i]=dict(id=i,name=name,folder=folder,parents=list(parents),isAppAuthorized=mine,text=text,trashed=False,createdTime=at or '2026-12-25T10:%02d:00Z'%n[0]); return i
CORS={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
def google(route):
    q={k:v[0] for k,v in parse_qs(urlparse(route.request.url).query).items()}
    cfg['auth']=q
    scope=q['scope'].split()[0] if cfg['partial'] else q['scope']
    from urllib.parse import urlencode
    frag=urlencode(dict(access_token='tok',expires_in=3600,state='wrong' if cfg['badState'] else q['state'],scope=scope))
    route.fulfill(content_type='text/html',body='<script>location.replace(%s)</script>'%json.dumps(q['redirect_uri']+'#'+frag))
def api(route):
    r=route.request; u=urlparse(r.url); q={k:v[0] for k,v in parse_qs(u.query).items()}
    def out(body,status=200): route.fulfill(status=status,headers={**CORS,'content-type':'application/json'},body=body if isinstance(body,str) else json.dumps(body))
    if r.method=='OPTIONS': return out('')
    assert r.headers['authorization']=='Bearer tok'
    if cfg['expired']: return out({'error':{'message':'Invalid Credentials'}},401)
    if u.path.startswith('/upload/'):
        parts=r.post_data.split('\r\n'); meta=json.loads(parts[3]); text=parts[7]
        p=meta['parents'][0]
        if cfg['foreignRefuses'] and not files[p]['isAppAuthorized']: return out({'error':{'message':'File not found'}},404)
        return out({'id':add(meta['name'],parents=[p],text=text)})
    if r.method=='POST': b=r.post_data_json; return out({'id':add(b['name'],folder=True)})
    if r.method=='PATCH':
        f=files[u.path.split('/')[-1]]; assert f['isAppAuthorized']; f['trashed']=True; return out({})
    if q.get('alt')=='media': return out(files[u.path.split('/')[-1]]['text'])
    folder='name = ' in q['q']
    hits=[f for f in files.values() if not f['trashed'] and f['folder']==folder and (folder or 'chess-drill-backup' in f['name'])]
    hits.sort(key=lambda f:f['createdTime'],reverse=True)
    out({'files':[{k:f[k] for k in('id','name','createdTime','isAppAuthorized')} for f in hits]})
sample=open(str(sample_path)).read(); nlines=len(json.loads(sample)['repertoire'])
old=add('Chess Drill backups',folder=True,mine=False)
claude=add('chess-drill-backup 2026-12-23 starter.json',parents=[old],mine=False,text=sample,at='2026-12-23T10:00:00Z')
live=lambda:sorted(f['name'] for f in files.values() if not f['trashed'] and not f['folder'])
with sync_playwright() as p:
    b=p.chromium.launch(); ctx=b.new_context(viewport={'width':375,'height':740},service_workers='block')
    ctx.route('https://accounts.google.com/**',google); ctx.route('https://www.googleapis.com/**',api)
    g=ctx.new_page(); errs=[]; g.on('pageerror',lambda e:errs.append(str(e))); g.on('dialog',lambda d:d.accept())
    note=lambda:g.inner_text('#driveNote')
    def wait(t): g.wait_for_function("t=>document.getElementById('driveNote')?.textContent.includes(t)",arg=t,timeout=15000)
    g.goto(APP); g.wait_for_selector('#app:not([hidden])')
    print('3 box hidden',not g.is_visible('#clientBox'))
    g.click('#restoreBtn'); g.wait_for_selector('#backups button'); print('4',note(),'| url clean',g.url==APP,'| redirect',cfg['auth']['redirect_uri'],cfg['auth']['response_type'],cfg['auth']['client_id'][:12])
    g.click('#backups button'); g.click('#backups button'); wait('Restored'); print('5',note())
    g.screenshot(path=str(work/'drive.png'),full_page=True)
    g.click('#backupBtn'); wait('Saved to Drive'); print('6',note().replace('\n',' | '), '| in old folder', [f['parents'] for f in files.values() if f['mine' if False else 'isAppAuthorized'] and not f['folder']][-1]==[old])
    for i in range(5): g.click('#backupBtn'); wait('Saved to Drive'); time.sleep(1.05)
    print('7 live',len(live()),'claude one kept',claude in [i for i,f in files.items() if not f['trashed']],'|',note().replace('\n',' | '))
    g.evaluate("localStorage.removeItem('chessdrill.google.token')")
    g.click('#backupBtn'); wait('Saved to Drive'); print('8 signed in again and finished the backup:',note().split('\n')[0])
    cfg['expired']=True; g.click('#backupBtn'); wait('expired'); print('9',note()); cfg['expired']=False
    cfg['foreignRefuses']=True
    for f in files.values():
        if f['folder'] and f['isAppAuthorized']: f['trashed']=True
    g.click('#backupBtn'); wait('Saved to Drive'); print('10 own folder made:',sum(f['folder'] and f['isAppAuthorized'] and not f['trashed'] for f in files.values())==1)
    g.evaluate("localStorage.removeItem('chessdrill.google.token')"); cfg['badState']=True; g.click('#backupBtn'); wait('did not match'); print('11',note())
    cfg['badState']=False; g.evaluate("localStorage.removeItem('chessdrill.google.token')"); cfg['partial']=True; g.click('#backupBtn'); wait('not fully'); print('12',note()); cfg['partial']=False
    ctx.set_offline(True); g.click('#backupBtn'); wait('No connection'); print('13',note()); ctx.set_offline(False)
    with g.expect_download() as d: g.evaluate("navigator.canShare=undefined"); g.click('#saveFileBtn')
    print('14 file backup',d.value.suggested_filename)
    g.set_input_files('#restoreFile',str(sample_path)); wait('Restored'); print('15',note())
    print('width',g.evaluate('document.documentElement.scrollWidth'),'errors',errs); b.close()
s.shutdown()
