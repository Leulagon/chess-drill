// Rebuilds site/seed.js from the PGN files in repertoire/. Run: node tools/make_seed.js
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const Core = require('../site/core.js');
let lines = [];
for (const [dir, c] of [['white', 'w'], ['black', 'b']]) {
  const folder = path.join(root, 'repertoire', dir);
  for (const file of fs.readdirSync(folder).sort()) {
    for (const g of Core.parseGames(fs.readFileSync(path.join(folder, file), 'utf8'))) {
      const line = { c, m: g.moves.join(' ') };
      if (g.error) throw new Error(file + ': ' + g.error);
      const clash = Core.conflicts(lines, line);
      if (clash.length) console.warn('Clash skipped in ' + file + ': ' + JSON.stringify(clash[0]));
      else lines = Core.addLine(lines, line, false);
    }
  }
}
fs.writeFileSync(path.join(root, 'site', 'seed.js'), 'window.SEED = ' + JSON.stringify(lines, null, 1) + ';\n');
console.log('white', lines.filter(l => l.c === 'w').length, 'black', lines.filter(l => l.c === 'b').length);
