// Turns the saved lines into a tree of branches and names the openings in it.
// Names are matched by position, so a different move order still gets the right name.
(function (root) {
  const Core = root.Core || require('./core.js');
  const BOOK = root.BOOK || (typeof require === 'function' ? require('./openings.js') : {}); // detailed names
  // Each opening is listed under the side that chooses it, so that you are only shown the
  // ones your opponent can play against you. Setups of your own are left out.
  const NAMES = [
    // Black's openings, shown with your White lines.
    ['e4 e5 Nf3 f6', 'Damiano Defence', 'b'],
    ['e4 e5 Nf3 f5', 'Latvian Gambit', 'b'],
    ['e4 e5 Nf3 d5', 'Elephant Gambit', 'b'],
    ['e4 e5 Nf3 d6', 'Philidor Defence', 'b'],
    ['e4 e5 Nf3 d6 d4', 'Philidor Defence', 'b'],
    ['e4 e5 Nf3 d6 d4 Nf6 Nc3 Nbd7', 'Philidor, Hanham Variation', 'b'],
    ['e4 e5 Nf3 Nf6', "Petrov's Defence", 'b'],
    ['e4 c5', 'Sicilian Defence', 'b'],
    ['e4 c6', 'Caro-Kann Defence', 'b'],
    ['e4 d5', 'Scandinavian Defence', 'b'],
    ['e4 e6', 'French Defence', 'b'],
    ['e4 g6', 'Modern Defence', 'b'],
    ['e4 d6', 'Pirc Defence', 'b'],
    ['e4 d6 d4 Nf6', 'Pirc Defence', 'b'],
    ['e4 d6 d4 g6', 'Modern Defence', 'b'],
    ['e4 d6 d4 Nc6', 'Nimzowitsch Defence', 'b'],
    // White's openings, shown with your Black lines.
    ['e4 e5 Nf3 Nc6 Bc4', 'Italian Game', 'w'],
    ['e4 e5 Nf3 Nc6 Bb5', 'Ruy Lopez', 'w'],
    ['e4 e5 Nf3 Nc6 d4', 'Scotch Game', 'w'],
    ['e4 e5 Nf3 Nc6 c3', 'Ponziani Opening', 'w'],
    ['e4 e5 Nf3 Nc6 d3', "King's Knight, 3.d3", 'w'],
    ['e4 e5 Nf3 Nc6 Nc3 Nf6', 'Four Knights Game', 'w'],
    ['e4 e5 Nf3 Nc6 Nc3 Nf6 d3', 'Four Knights Game', 'w'],
    ['e4 e5 Nc3', 'Vienna Game', 'w'],
    ['e4 e5 Nc3 Nf6 f4', 'Vienna Gambit', 'w'],
    ['e4 e5 f4', "King's Gambit", 'w'],
    ['d4 d5 c4', "Queen's Gambit", 'w'],
    ['e3', "Van 't Kruijs Opening", 'w'],
    ['b3', 'Nimzowitsch-Larsen Attack', 'w'],
  ];

  // Broad names, only for saying what is on the board. They are too wide to practise by.
  const GENERAL = [
    ['e4', "King's Pawn Opening"],
    ['e4 e5', 'Open Game'],
    ['e4 e5 Nf3', "King's Knight Opening"],
    ['d4', "Queen's Pawn Opening"],
  ];

  const keyAfter = moves => {
    const game = new Core.Chess();
    moves.split(' ').forEach(m => game.move(m));
    return Core.positionKey(game);
  };
  let byKey, general;
  function names() {
    return byKey || (byKey = new Map(NAMES.map(([moves, name, side]) => [keyAfter(moves), { name, moves, side }])));
  }
  const broad = () => general || (general = new Map(GENERAL.map(([moves, name]) => [keyAfter(moves), name])));

  // Playing moves out is slow on a phone, and the screen is redrawn on every tap, so each
  // position is worked out once and remembered by the moves that lead to it.
  const seen = new Map();
  function replay(moves) {
    let path = '', fen;
    return moves.split(' ').map(san => {
      path = path ? path + ' ' + san : san;
      let at = seen.get(path);
      if (!at) {
        const game = fen ? new Core.Chess(fen) : new Core.Chess();
        game.move(san);
        const key = Core.positionKey(game);
        at = { fen: game.fen(), hit: names().get(key), general: broad().get(key), book: BOOK[Core.hash(key)] };
        seen.set(path, at);
      }
      fen = at.fen;
      return { san, path, hit: at.hit, general: at.general, book: at.book };
    });
  }

  // The most exact name among the positions these moves pass through, or ''.
  function nameAt(moves) {
    let name = '';
    if (moves.length) for (const s of replay(moves.join(' '))) name = s.book || s.hit?.name || s.general || name;
    return name;
  }

  // The names one line passes through that belong to the other side. A line that becomes a
  // Modern is not also counted as a Pirc, although both can start 1...d6.
  function theirNames(moves, you) {
    const steps = replay(moves);
    const modern = steps.some(s => s.hit?.name === 'Modern Defence');
    return steps.map(({ san, path, hit }) => ({ san, path,
      hit: hit && hit.side !== you && !(modern && hit.name === 'Pirc Defence') ? hit : undefined }));
  }

  // lines: [{m, i}] of one colour, the one you play (you). Returns branches: {ply, moves, names, count, kids, line}.
  // line is the i of the saved line that stops at the end of the branch.
  // A branch is a run of moves that every line in it shares.
  function build(lines, you) {
    const top = { kids: new Map() };
    for (const line of lines) {
      let node = top;
      for (const { san, path, hit } of theirNames(line.m, you)) {
        const name = hit ? (hit.moves === path ? hit.name : hit.name + ' (by transposition)') : '';
        let next = node.kids.get(san);
        if (!next) {
          next = { san, name, ply: path.split(' ').length - 1, count: 0, end: false, kids: new Map() };
          node.kids.set(san, next);
        }
        if (next.name !== name) next.name = ''; // only if every line through here has it
        next.count++;
        node = next;
      }
      node.end = true;
      node.line = line.i;
    }
    const branch = (first, above) => {
      const moves = [], found = [];
      let node = first;
      for (;;) {
        moves.push(node.san);
        const name = node.name.replace(' (by transposition)', '');
        if (name && name !== above) { found.push(node.name); above = name; } // say each opening once
        if (node.end || node.kids.size !== 1) break;
        node = node.kids.values().next().value;
      }
      return { ply: first.ply, moves, names: found, count: first.count, kids: sorted(node.kids, above), line: node.end ? node.line : undefined };
    };
    const sorted = (kids, above) => [...kids.values()].sort((a, b) => b.count - a.count || a.san.localeCompare(b.san))
      .map(kid => branch(kid, above));
    return sorted(top.kids);
  }

  // The openings you can practise on their own: every name the lines pass through, A to Z,
  // with the lines under each. A name that covers every line adds nothing to "All openings".
  // lines: [{m, i}] of one colour, the one you play (you).
  function openings(lines, you) {
    const found = new Map();
    for (const line of lines) {
      for (const { hit } of theirNames(line.m, you)) {
        if (!hit) continue;
        if (!found.has(hit.name)) found.set(hit.name, new Set());
        found.get(hit.name).add(line.i);
      }
    }
    return [...found].filter(([, ids]) => ids.size < lines.length)
      .map(([name, ids]) => ({ name, ids: [...ids] })).sort((a, b) => a.name.localeCompare(b.name));
  }

  // "3.Nxe5 fxe5", or "3...fxe5 4.Qh5+" when the branch starts with a black move.
  function moveText(moves, ply) {
    return moves.map((m, i) => {
      const p = ply + i, n = Math.floor(p / 2) + 1;
      return (p % 2 === 0 ? n + '.' : i === 0 ? n + '...' : '') + m;
    }).join(' ');
  }

  const api = { NAMES, build, openings, moveText, nameAt };
  if (typeof module !== 'undefined') module.exports = api; else root.Tree = api;
})(typeof window !== 'undefined' ? window : globalThis);
