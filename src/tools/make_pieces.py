# Builds site/pieces.js from the SVG sprite in the cm-chessboard package.
# Usage: python3 tools/make_pieces.py path/to/standard.svg
import json, sys, xml.etree.ElementTree as ET
from urllib.parse import quote

NS = 'http://www.w3.org/2000/svg'
ET.register_namespace('', NS)
root = ET.parse(sys.argv[1]).getroot()
pieces = {}
for colour in 'wb':
    for kind in 'kqrbnp':
        g = root.find(f".//{{{NS}}}g[@id='{colour}{kind}']")
        body = ET.tostring(g, encoding='unicode')
        svg = f'<svg xmlns="{NS}" viewBox="0 0 40 40">{body}</svg>'
        pieces[colour + kind] = 'data:image/svg+xml,' + quote(' '.join(svg.split()))
header = """/* Chess pieces by Wikimedia Commons users Cburnett and Rfc1394, modified by shaack
   for cm-chessboard. License: CC BY-SA 3.0, https://creativecommons.org/licenses/by-sa/3.0/
   Converted here to one image per piece. */
"""
open('site/pieces.js', 'w').write(header + 'window.PIECES = ' + json.dumps(pieces, indent=1) + ';\n')
