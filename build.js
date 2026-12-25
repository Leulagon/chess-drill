// Builds repertoire lines around a move you want to play: the replies Maia's players and
// Stockfish choose against it, each played out with best moves. The searches are passed in,
// so this file only decides what to ask and how to put the answers together.
(function (root) {
  const Core = root.Core || require('./core.js');
  const REPLIES = 5;        // taken from each of Maia and Stockfish
  const MY_MOVES_AFTER = 4; // your moves in each line after their reply
  const OPENING_PLIES = 20; // opening lines stop at move 10
  const DEEP_MS = 1500, QUICK_MS = 400, JUDGE_MS = 700;
  // A move is acceptable if it costs less than this many points of winning chances (out of 100).
  // From a level position that is about half a pawn; when one side is far ahead it allows more.
  const ACCEPTABLE = 5;

  // A Stockfish score (from the side to move) in pawns. Forced mate counts as 100.
  const pawns = s => s.type === 'mate' ? (s.value > 0 ? 100 : -100) : s.value / 100;
  const play = (game, uci) => game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

  function gameOf(moves) {
    const game = new Core.Chess();
    moves.forEach(m => game.move(m));
    return game;
  }

  // moves ends with your move. lines is the saved repertoire.
  // search(fen, howMany, ms) -> [{type, value, pv}], best first.
  // maia(fen, rating, howMany) -> [{uci, share}] or null when Maia cannot run.
  // Winning chances (0 to 100) for a score in pawns, on the curve Lichess uses.
  const chance = v => 100 / (1 + Math.exp(-0.368208 * v));

  // Is this move good enough, compared with Stockfish's best in the same position?
  // search as for build, plus a fourth argument to look at one move only.
  async function judge(fen, uci, search) {
    const best = (await search(fen, 1, JUDGE_MS))?.[0];
    if (!best) return null;
    const mine = best.pv[0] === uci ? best : (await search(fen, 1, JUDGE_MS, uci))?.[0];
    if (!mine) return null;
    const top = pawns(best), own = Math.min(pawns(mine), top);
    return { ok: chance(top) - chance(own) < ACCEPTABLE, top, own, cost: top - own, best: best.pv[0] };
  }

  async function build({ moves, lines, rating, search, maia, progress = () => {}, cancelled = () => false, maxPly = OPENING_PLIES }) {
    if (moves.length > maxPly) throw new Error('Opening lines stop at move ' + maxPly / 2 + '. Undo back to an earlier move.');
    const color = moves.length % 2 ? 'w' : 'b';
    const stop = () => { if (cancelled()) throw new Error('cancelled'); };
    const ask = async (fen, howMany, ms) => {
      const found = await search(fen, howMany, ms);
      stop();
      if (!found?.length) throw new Error('Stockfish gave no answer. Try again.');
      return found;
    };

    progress('Checking your move…');
    const before = gameOf(moves.slice(0, -1)), position = before.fen();
    const best = (await ask(position, 1, DEEP_MS))[0];
    const bestSan = play(before, best.pv[0]).san;

    const after = gameOf(moves);
    if (after.game_over()) throw new Error('The game is already over after that move.');
    progress('Finding their replies…');
    const engine = await ask(after.fen(), REPLIES, DEEP_MS);
    const room = moves.length < maxPly; // is their reply still inside the opening?
    const people = room ? await maia(after.fen(), rating, REPLIES) : [];
    stop();
    const chosen = moves[moves.length - 1];
    const edge = chosen === bestSan ? pawns(best) : -pawns(engine[0]);

    // Maia's choices first, then any of Stockfish's that are not among them.
    const replies = new Map();
    const reply = uci => {
      const san = play(gameOf(moves), uci).san;
      if (!replies.has(san)) replies.set(san, { san, share: null, rank: null });
      return replies.get(san);
    };
    (people || []).forEach(p => { reply(p.uci).share = p.share; });
    if (room) engine.forEach((e, i) => { reply(e.pv[0]).rank = i + 1; });

    // Where you already have a saved answer to a position, keep using it.
    const mine = lines.filter(l => l.c === color);
    const saved = new Map(mine.flatMap(l => Core.cardsFor(l)).map(c => [c.key, c.san]));
    const pivot = Core.positionKey(gameOf(moves.slice(0, -1)));
    saved.set(pivot, chosen);
    // Answers that hang off the move being replaced are not carried over.
    for (const l of mine) {
      const cards = Core.cardsFor(l), at = cards.findIndex(c => c.key === pivot && c.san !== chosen);
      if (at >= 0) cards.slice(at + 1).forEach(c => saved.delete(c.key));
    }

    const answers = new Map(); // position -> best move found, so lines that transpose agree
    const candidates = [];
    let n = 0;
    if (!room) candidates.push({ san: null, share: null, rank: null, edge: null, moves: [...moves] });
    for (const r of replies.values()) {
      n++;
      const game = gameOf(moves);
      game.move(r.san);
      const line = [...moves, r.san];
      let yours = 0, first = null;
      while (yours < MY_MOVES_AFTER && line.length < maxPly && !game.game_over()) {
        progress('Line ' + n + ' of ' + replies.size + '…');
        const myTurn = game.turn() === color, key = Core.positionKey(game);
        let san = myTurn ? saved.get(key) : null;
        if (!san || (myTurn && !first)) {
          let top = answers.get(key);
          if (!top) answers.set(key, top = (await ask(game.fen(), 1, QUICK_MS))[0]);
          if (myTurn && !first) first = top;
          if (!san) san = play(gameOf([...line]), top.pv[0]).san;
        }
        if (!game.move(san)) throw new Error('A saved move did not fit: ' + san);
        line.push(san);
        if (myTurn) {
          yours++;
          if (yours === MY_MOVES_AFTER) break;
        }
      }
      // A line should end on your move, unless the game finished first or that would drop their reply.
      if (!game.game_over() && game.turn() === color && line.length > moves.length + 1) line.pop();
      candidates.push({ ...r, edge: first ? pawns(first) : null, moves: line });
    }
    return { color, chosen, edge, bestSan, bestEdge: pawns(best), cost: Math.max(0, pawns(best) - edge),
      bad: chance(pawns(best)) - chance(edge) >= ACCEPTABLE,
      noMaia: !people, candidates };
  }

  // The saved repertoire with the chosen lines added, replacing moves they disagree with.
  function apply(lines, color, chosenLines) {
    return chosenLines.reduce((all, moves) => Core.addLine(all, { c: color, m: moves.join(' ') }, true), lines);
  }

  // Saved lines that adding these would cut back, with the move each one loses.
  function replaced(lines, color, chosenLines) {
    const out = new Map();
    for (const moves of chosenLines)
      for (const c of Core.conflicts(lines, { c: color, m: moves.join(' ') }))
        if (!out.has(c.index)) out.set(c.index, c);
    return [...out.values()];
  }

  const score = v => v >= 100 ? 'mate for you' : v <= -100 ? 'mate against you' : (v > 0 ? '+' : '') + v.toFixed(1);

  const api = { build, judge, apply, replaced, score };
  if (typeof module !== 'undefined') module.exports = api; else root.Builder = api;
})(typeof window !== 'undefined' ? window : globalThis);
