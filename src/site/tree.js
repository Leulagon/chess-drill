// Turns the saved lines into a tree of branches and names the openings in it.
// Names are matched by position, so a different move order still gets the right name.
(function (root) {
  const Core = root.Core || require('./core.js');
  const NAMES = [
    ['e4', "King's Pawn Opening"],
    ['e4 e5', 'Open Game'],
    ['e4 e5 Nf3', "King's Knight Opening"],
    ['e4 e5 Nf3 f6', 'Damiano Defence'],
    ['e4 e5 Nf3 f5', 'Latvian Gambit'],
    ['e4 e5 Nf3 d5', 'Elephant Gambit'],
    ['e4 e5 Nf3 d6', 'Philidor Defence'],
    ['e4 e5 Nf3 d6 d4 exd4 Nxd4', 'Philidor, Exchange Variation'],
    ['e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7', 'Philidor, Hanham Variation'],
    ['e4 e5 Nf3 Nf6', "Petrov's Defence"],
    ['e4 e5 Nf3 Nc6 Bc4', 'Italian Game'],
    ['e4 e5 Nf3 Nc6 Bb5', 'Ruy Lopez'],
    ['e4 e5 Nf3 Nc6 d4', 'Scotch Game'],
    ['e4 e5 Nf3 Nc6 c3', 'Ponziani Opening'],
    ['e4 e5 Nf3 Nc6 c3 d5 Qa4 f6', 'Steinitz Variation'],
    ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'Four Knights Game'],
    ['e4 e5 Nf3 Nc6 Nc3 Nf6 d3', 'Four Knights Game'],
    ['e4 e5 Nc3', 'Vienna Game'],
    ['e4 e5 Nc3 Nf6 f4', 'Vienna Gambit'],
    ['e4 e5 f4', "King's Gambit"],
    ['e4 c5', 'Sicilian Defence'],
    ['e4 c6', 'Caro-Kann Defence'],
    ['e4 d5', 'Scandinavian Defence'],
    ['e4 e6', 'French Defence'],
    ['e4 e6 Nf3 d5 Nc3', 'French, Two Knights Variation'],
    ['e4 g6', 'Modern Defence'],
    ['e4 d6', 'Pirc Defence'],
    ['e4 d6 d4 g6', 'Modern Defence'],
    ['e4 d6 d4 g6 Nc3 Bg7 Be3', '150 Attack setup'],
    ['e4 d6 d4 Nf6 Nc3 g6 Be3', 'Pirc, 150 Attack'],
    ['e4 d6 d4 Nc6', 'Nimzowitsch Defence'],
    ['d4 d5 c4', "Queen's Gambit"],
  ];

  let byKey;
  function names() {
    if (byKey) return byKey;
    byKey = new Map();
    for (const [moves, name] of NAMES) {
      const game = new Core.Chess();
      moves.split(' ').forEach(m => game.move(m));
      byKey.set(Core.positionKey(game), { name, moves });
    }
    return byKey;
  }

  // lines: [{m, i}] of one colour. Returns branches: {ply, moves, names, count, kids, line}.
  // line is the i of the saved line that stops at the end of the branch.
  // A branch is a run of moves that every line in it shares.
  function build(lines) {
    const top = { kids: new Map() };
    for (const line of lines) {
      const game = new Core.Chess(), path = [];
      let node = top;
      for (const san of line.m.split(' ')) {
        game.move(san);
        path.push(san);
        let next = node.kids.get(san);
        if (!next) {
          const hit = names().get(Core.positionKey(game));
          const name = hit && (hit.moves === path.join(' ') ? hit.name : hit.name + ' (by transposition)');
          next = { san, name, ply: path.length - 1, count: 0, end: false, kids: new Map() };
          node.kids.set(san, next);
        }
        next.count++;
        node = next;
      }
      node.end = true;
      node.line = line.i;
    }
    const branch = first => {
      const moves = [], found = [];
      let node = first;
      for (;;) {
        moves.push(node.san);
        if (node.name) found.push(node.name);
        if (node.end || node.kids.size !== 1) break;
        node = node.kids.values().next().value;
      }
      return { ply: first.ply, moves, names: found, count: first.count, kids: sorted(node.kids), line: node.end ? node.line : undefined };
    };
    const sorted = kids => [...kids.values()].sort((a, b) => b.count - a.count || a.san.localeCompare(b.san)).map(branch);
    return sorted(top.kids);
  }

  // "3.Nxe5 fxe5", or "3...fxe5 4.Qh5+" when the branch starts with a black move.
  function moveText(moves, ply) {
    return moves.map((m, i) => {
      const p = ply + i, n = Math.floor(p / 2) + 1;
      return (p % 2 === 0 ? n + '.' : i === 0 ? n + '...' : '') + m;
    }).join(' ');
  }

  const api = { NAMES, build, moveText };
  if (typeof module !== 'undefined') module.exports = api; else root.Tree = api;
})(typeof window !== 'undefined' ? window : globalThis);
