"""Builds dist-offline/: the same app as site/, installable and able to run with no connection."""
import hashlib, json, pathlib, shutil

root = pathlib.Path(__file__).resolve().parent.parent
out = root / 'dist-offline'
shutil.rmtree(out, ignore_errors=True)
shutil.copytree(root / 'site', out)
(out / 'seed.js').write_text('window.SEED = []; // your lines come from a backup file\n')
for f in (root / 'offline').iterdir():
    if f.name != 'sw.js':
        shutil.copy(f, out / f.name)

html = (out / 'index.html').read_text()
head = '''<link rel="manifest" href="manifest.webmanifest">
<link rel="apple-touch-icon" href="icon-180.png">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Chess Drill">
</head>'''
assert '</head>' in html and '<div id="app" hidden>' in html
html = html.replace('</head>', head, 1)
assert '<script src="app.js"></script>' in html
html = html.replace('<script src="app.js"></script>', '<script src="drive.js"></script>\n<script src="claude-api.js"></script>\n<script src="app.js"></script>', 1)
html = html.replace('<div id="app" hidden>', '<div id="offlineNote" class="muted" role="status"></div>\n  <div id="app" hidden>', 1)
html = html.replace('</style>', '.focus #offlineNote{display:none}\n</style>', 1)
html = html.replace('</body>', '<script src="register.js"></script>\n</body>', 1)
(out / 'index.html').write_text(html)

files = {p.relative_to(out).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest()[:12]
         for p in sorted(out.rglob('*')) if p.is_file()}
sw = (root / 'offline' / 'sw.js').read_text().replace('__FILES__', json.dumps(files, indent=1))
(out / 'sw.js').write_text(sw)
(out / '.nojekyll').write_text('')  # GitHub Pages: serve the files as they are
print(len(files), 'files,', round(sum((out / f).stat().st_size for f in files) / 1e6, 1), 'MB')
