// Builds the question sent to Claude about one move. The facts about who attacks what are
// worked out from the board here, so that the explanation does not have to guess them.
(function (root) {
  const FILES = 'abcdefgh';
  const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
  const SIDE = { w: 'White', b: 'Black' };
  const STEPS = {
    n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]],
    k: [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]],
    b: [[1, 1], [1, -1], [-1, 1], [-1, -1]],
    r: [[1, 0], [-1, 0], [0, 1], [0, -1]]
  };
  STEPS.q = [...STEPS.b, ...STEPS.r];
  const ALL = [...FILES].flatMap(f => [...'12345678'].map(r => f + r));

  // Squares the piece on `from` attacks or protects (pins are ignored).
  function reach(game, from) {
    const p = game.get(from);
    if (!p) return [];
    const x = FILES.indexOf(from[0]), y = Number(from[1]) - 1, out = [];
    const inside = (a, b) => a >= 0 && a < 8 && b >= 0 && b < 8;
    const name = (a, b) => FILES[a] + (b + 1);
    if (p.type === 'p') {
      const up = p.color === 'w' ? 1 : -1;
      for (const dx of [-1, 1]) if (inside(x + dx, y + up)) out.push(name(x + dx, y + up));
      return out;
    }
    for (const [dx, dy] of STEPS[p.type]) {
      let a = x + dx, b = y + dy;
      while (inside(a, b)) {
        out.push(name(a, b));
        if (p.type === 'n' || p.type === 'k' || game.get(name(a, b))) break;
        a += dx; b += dy;
      }
    }
    return out;
  }

  const pieces = (game, color) => ALL.filter(sq => game.get(sq)?.color === color);
  const label = (game, sq) => NAMES[game.get(sq).type] + ' on ' + sq;
  const attackers = (game, sq, color) => pieces(game, color).filter(from => reach(game, from).includes(sq));
  const list = (game, squares) => squares.length ? squares.map(sq => label(game, sq)).join(', ') : 'nothing';

  function facts(ChessClass, beforeFen, san) {
    const before = new ChessClass(beforeFen), after = new ChessClass(beforeFen);
    const m = after.move(san), us = m.color, them = us === 'w' ? 'b' : 'w';
    const out = [];
    let text = SIDE[us] + ' played ' + san + ': the ' + NAMES[m.piece] + ' went from ' + m.from + ' to ' + m.to;
    if (m.captured) text += ', capturing a ' + NAMES[m.captured];
    if (m.flags.includes('k') || m.flags.includes('q')) text += ' (castling, so the rook moved too)';
    if (after.in_checkmate()) text += ', giving checkmate';
    else if (after.in_check()) text += ', giving check';
    out.push(text + '.');
    for (const c of ['w', 'b']) out.push(SIDE[c] + ' pieces now: ' + pieces(after, c).map(sq => (after.get(sq).type === 'p' ? '' : after.get(sq).type.toUpperCase()) + sq).join(' '));

    const hit = reach(after, m.to);
    const targets = hit.filter(sq => after.get(sq)?.color === them);
    out.push('The moved piece now attacks: ' + (targets.length ? targets.map(sq => {
      const guards = attackers(after, sq, them);
      return label(after, sq) + (guards.length ? ' (defended by ' + list(after, guards) + ')' : ' (undefended)');
    }).join('; ') : 'nothing') + '.');
    out.push('It now protects: ' + list(after, hit.filter(sq => after.get(sq)?.color === us)) + '.');
    out.push('It is attacked by: ' + list(after, attackers(after, m.to, them)) + '; protected by: ' + list(after, attackers(after, m.to, us)) + '.');

    const dropped = reach(before, m.from).filter(sq => sq !== m.to && before.get(sq)?.color === us && !attackers(after, sq, us).length);
    if (dropped.length) out.push('Left with no protector after this move: ' + list(after, dropped) + '.');

    for (const sq of pieces(after, us)) {
      if (sq === m.to || !'brq'.includes(after.get(sq).type) || before.get(sq)?.type !== after.get(sq).type) continue;
      const was = reach(before, sq), opened = reach(after, sq).filter(t => !was.includes(t));
      if (opened.length) out.push('It opens a line for the ' + label(after, sq) + ', which now also reaches ' + opened.join(' ') + '.');
    }
    const centre = hit.filter(sq => ['d4', 'd5', 'e4', 'e5'].includes(sq));
    if (centre.length) out.push('The moved piece controls these central squares: ' + centre.join(' ') + '.');
    return out;
  }

  // moveName is like "3. Bc4". `before` and `after` are Stockfish lines as ready-made text, or ''.
  function prompt({ learner, mover, moveName, history, beforeFen, checked, before, after, hideReply }) {
    return [
      'You are a chess coach explaining one opening move to a beginner who is playing ' + SIDE[learner] + '.',
      'Explain the move ' + moveName + ', played by ' + (mover === learner ? 'the learner' : 'the opponent') + ' (' + SIDE[mover] + ').',
      'Moves so far: ' + history,
      'Position before the move (FEN): ' + beforeFen,
      'Facts computed from the board (pins are not considered):\n- ' + checked.join('\n- '),
      before && 'Stockfish’s best choices before this move:\n' + before,
      after && 'Stockfish after this move:\n' + after,
      'Answer in 3 to 5 short sentences of plain English: what the move does and the idea behind it. ' +
      'Name the opening or the idea if you are sure of it. If Stockfish shows the move is clearly worse than another, say so and why. ' +
      'Only claim threats and plans that the facts and Stockfish lines support. No headings, lists or markdown.',
      hideReply && 'The learner still has to find the next move from memory: do not name or hint at the move they should play.'
    ].filter(Boolean).join('\n\n');
  }

  const api = { reach, facts, prompt };
  if (typeof module !== 'undefined') module.exports = api; else root.Explain = api;
})(this);
