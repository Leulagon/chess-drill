// Builds site/openings.js from Lichess's opening list (CC0), https://github.com/lichess-org/chess-openings
// Usage: node tools/openings.js <folder holding a.tsv to e.tsv>
// Positions are stored as short ids, so a different move order still finds the name.
const fs = require('fs'), path = require('path');
const C = require('../site/core.js');
const book = {}, keys = {};
let read = 0;
for (const letter of 'abcde') {
  const rows = fs.readFileSync(path.join(process.argv[2], letter + '.tsv'), 'utf8').trim().split('\n').slice(1);
  for (const row of rows) {
    const [, name, pgn] = row.split('\t');
    const game = new C.Chess();
    for (const san of pgn.replace(/\d+\./g, ' ').trim().split(/\s+/)) if (!game.move(san)) throw new Error('Bad move in ' + name);
    const key = C.positionKey(game), id = C.hash(key);
    if (keys[id] && keys[id] !== key) throw new Error('Two positions share the id ' + id);
    keys[id] = key; book[id] = name; read++;
  }
}
fs.writeFileSync(path.join(__dirname, '../site/openings.js'),
  '// Opening names from lichess-org/chess-openings (CC0). Made by tools/openings.js.\n' +
  '(function (root) {\n  const BOOK = ' + JSON.stringify(book) + ';\n' +
  "  if (typeof module !== 'undefined') module.exports = BOOK; else root.BOOK = BOOK;\n" +
  "})(typeof window !== 'undefined' ? window : globalThis);\n");
console.log(read, 'openings,', Object.keys(book).length, 'positions');
