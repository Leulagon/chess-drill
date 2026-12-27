// The Spots tab: single positions you want to get right, such as a mate you missed. You add
// them by hand from a game, and they come back on the same schedule as the openings.
// Loaded before app.js, so nothing here runs until the screen is first drawn.
const Spots = (() => {
  let add = null;   // { moves, n, side, game loaded?, answer: {start, played, moves} | null, note }
  let run = null;   // the spot being drilled
  let wired = false, armed = null, said = '', moveOn = null; // moveOn: the pause after a clean solve
  const CLEAN_PAUSE_MS = 1000, MATE_MS = 1500;

  const all = () => Store.get().spots || [];
  const due = s => Core.isDue(Store.get().progress, Core.spotId(s), Date.now());
  const sideName = c => c === 'w' ? 'White' : 'Black';
  const moveNumber = fen => Number(fen.split(' ')[5]);
  const save = (key, value) => Store.save(key, value).catch(() => {}); // status line shows it
  const gameAt = (moves, n) => { const g = new Core.Chess(); moves.slice(0, n).forEach(m => g.move(m)); return g; };
  const answerGame = () => { const g = new Core.Chess(add.answer.start); add.answer.moves.forEach(m => g.move(m)); return g; };

  function numberedFrom(fen, moves) { // "11. Nb5 Bf5 12. Nxd6"
    const black = fen.split(' ')[1] === 'b', first = moveNumber(fen);
    return moves.map((san, i) => {
      const ply = i + (black ? 1 : 0), white = ply % 2 === 0;
      return (white ? (first + ply / 2) + '. ' : i ? '' : first + '... ') + san;
    }).join(' ');
  }

  function search(fen, howMany, ms, only) { // shares the background engine, one question at a time
    return engineQueue = engineQueue.then(() => new Promise(done =>
      explainEngine.analyse(fen, r => r.done && done(r.lines), () => done(null), ms, howMany, only)));
  }

  // ---------- the list ----------
  function renderHome() {
    const spots = all(), waiting = spots.filter(due).length;
    $('spotCount').textContent = !spots.length ? 'No spots yet. Tap Add spot and paste a game.'
      : waiting ? waiting + ' of ' + spots.length + ' spots due.' : 'Nothing due. ' + spots.length + ' spots saved.';
    $('spotDue').disabled = !waiting;
    $('spotAll').disabled = !spots.length;
    const list = $('spotList');
    list.textContent = '';
    for (const s of spots.slice().reverse()) {
      const id = Core.spotId(s), record = Store.get().progress[id];
      const row = el('div', undefined, 'spot');
      const go = el('button', undefined, 'choose');
      go.appendChild(el('strong', s.note || (s.played && s.played !== s.m[0] ? 'You played ' + s.played : sideName(s.c) + ' to move')));
      go.appendChild(el('span', sideName(s.c) + ' · move ' + moveNumber(s.fen) + ' · '
        + (record ? 'every ' + record.days + 'd' + (due(s) ? ', due' : '') : 'new'), 'muted'));
      go.onclick = () => start([s]);
      const drop = el('button', armed === id ? 'Sure?' : '✕', 'drop');
      drop.setAttribute('aria-label', 'Delete spot');
      drop.onclick = () => {
        if (armed !== id) { armed = id; return render(); }
        armed = null;
        const progress = { ...Store.get().progress };
        delete progress[id];
        save('progress', progress);
        save('spots', all().filter(x => Core.spotId(x) !== id));
        render();
      };
      row.append(go, drop);
      list.appendChild(row);
    }
  }

  // ---------- adding ----------
  function newSpot() { add = { moves: [], n: 0, loaded: false, side: 'w', answer: null }; said = ''; $('spotPgn').value = ''; $('spotNote').value = ''; render(); }

  function loadGame() {
    const p = Core.parseMoves($('spotPgn').value);
    if (!p.moves.length) { said = p.error || 'Paste a game first.'; return render(); }
    add = { moves: p.moves, n: p.moves.length, loaded: true, side: add.side, answer: null };
    said = p.error || '';
    render();
  }

  // The position to solve: the board as it is now, or just before a move tapped in the game.
  function pickSpot(n) {
    const game = gameAt(add.moves, n);
    if (game.game_over()) { said = 'The game is over there. Step back.'; return render(); }
    add.n = n;
    add.side = game.turn();
    add.answer = { start: game.fen(), played: add.moves[n] || null, moves: [] };
    said = ''; selected = null; $('spotNote').value = '';
    render();
    scrollTo(0, 0); // the move list is long; bring the board back into view
  }

  function addMove(from, to) {
    if (add.answer) {
      if (answerGame().move({ from, to, promotion: 'q' })) {
        const g = answerGame(); add.answer.moves.push(g.move({ from, to, promotion: 'q' }).san);
      }
    } else { // setting a position up by playing the moves
      const g = gameAt(add.moves, add.n), m = g.move({ from, to, promotion: 'q' });
      if (!m) return;
      add.moves = add.moves.slice(0, add.n).concat(m.san);
      add.n++;
    }
    said = '';
    render();
  }

  async function engineMove() {
    const answer = add.answer, game = answerGame(), fen = game.fen();
    if (game.game_over()) return;
    said = 'Stockfish is thinking…'; render();
    const best = (await search(fen, 1, 1500))?.[0];
    if (add?.answer !== answer || answerGame().fen() !== fen) return; // you moved on
    if (!best) said = 'Stockfish could not run here.';
    else {
      const uci = best.pv[0], m = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      answer.moves.push(m.san);
      said = '';
    }
    render();
  }

  function saveSpot() {
    const a = add.answer, moves = a.moves.length % 2 ? a.moves : a.moves.slice(0, -1); // end on your move
    if (!moves.length) return;
    const spot = { c: add.side, fen: a.start, m: moves, note: $('spotNote').value.trim(), made: Date.now() };
    if (a.played) spot.played = a.played;
    const id = Core.spotId(spot), old = all().find(s => Core.spotId(s) === id);
    if (old && old.m.join(' ') !== moves.join(' ')) { // a different answer starts fresh
      const progress = { ...Store.get().progress };
      delete progress[id];
      save('progress', progress);
    }
    save('spots', all().filter(s => Core.spotId(s) !== id).concat(spot));
    add.answer = null;
    said = add.loaded ? 'Saved. Tap another move from this game, or Done.' : 'Saved. Set up another, or Done.';
    $('spotNote').value = '';
    render();
  }

  function renderAdd() {
    const a = add.answer, game = a ? answerGame() : gameAt(add.moves, add.n);
    const yours = a && a.moves.length % 2 === 0;
    $('spotMessage').textContent = said || (!a
      ? (add.loaded ? 'Tap the move where you went wrong.' : 'Paste a game, or play moves to set up the position.')
      : game.game_over() ? 'Now save it.'
      : !a.moves.length ? sideName(add.side) + ' to move. Play what you should have played.' + (a.played ? ' (You played ' + a.played + '.)' : '')
      : yours ? 'Play your next move, or save.' : 'Save, or play their reply to keep going.');
    $('pasteBox').hidden = !!a || add.loaded || add.n > 0;
    const last = game.history({ verbose: true }).pop();
    drawBoard($('spotBoard'), game, addMove, null, false, last ? [last.from, last.to] : [], add.side);
    $('spotSteps').hidden = !!a || !add.moves.length;
    $('spotPrev').disabled = !add.n;
    $('spotNext').disabled = add.n >= add.moves.length;
    $('spotHere').hidden = !!a || !add.n;
    const chips = $('spotChips');
    chips.textContent = '';
    if (!a && add.loaded) add.moves.forEach((san, i) => {
      const b = el('button', (i % 2 ? '' : (i / 2 + 1) + '. ') + san);
      b.setAttribute('aria-pressed', i === add.n);
      b.onclick = () => pickSpot(i);
      chips.appendChild(b);
    });
    $('spotAnswer').hidden = !a;
    if (a) {
      $('spotLine').textContent = numberedFrom(a.start, a.moves);
      $('spotUndo').textContent = a.moves.length ? 'Undo' : 'Back to game';
      $('spotBest').disabled = game.game_over();
      $('spotSave').disabled = !a.moves.length;
    }
  }

  // ---------- drilling ----------
  function start(queue) {
    run = { queue: queue.slice(), total: queue.length, done: 0, failed: new Set(), past: [], look: null }; // past: finished spots, for Back
    next();
  }

  function next() {
    clearTimeout(moveOn);
    if (!run) return;
    if (run.solved) run.past.push({ spot: run.spot, game: run.game, off: run.off });
    const spot = run.queue.shift();
    if (!spot) { run = null; return render(); }
    Object.assign(run, { spot, game: new Core.Chess(spot.fen), ply: 0, off: false, left: 0, missed: false, hint: null, solved: false, busy: false, verdict: null, peeked: false });
    selected = null;
    render();
  }

  // One grade for the whole spot: the first miss, or solving it without one.
  function grade(correct) {
    const progress = Store.get().progress, now = Date.now(), id = Core.spotId(run.spot);
    const result = Core.grade(progress, id, correct, now);
    if (result === progress[id]) return;
    save('progress', { ...progress, [id]: result });
    Store.log([id, now, correct ? 3 : 1].join(','));
  }

  function miss() {
    if (!run.missed) grade(false);
    run.missed = true;
    if (run.off) return void mateHint(run); // the saved line no longer applies
    const want = run.game.moves({ verbose: true }).find(m => m.san === run.spot.m[run.ply]);
    run.hint = [want.from, want.to];
  }

  async function mateHint(r) {
    const fen = r.game.fen(), uci = (await search(fen, 1, MATE_MS))?.[0]?.pv[0];
    if (run !== r || !uci || r.game.fen() !== fen) return;
    r.hint = [uci.slice(0, 2), uci.slice(2, 4)];
    render();
  }

  function solved() {
    run.solved = true; run.done++;
    if (!run.missed) {
      if (!run.peeked) { grade(true); moveOn = setTimeout(next, CLEAN_PAUSE_MS); } // trying it in the sandbox first earns no credit
    }
    else if (!run.failed.has(run.spot)) { run.failed.add(run.spot); run.queue.push(run.spot); run.total++; } // once more at the end
  }

  // A spot whose saved line ends in mate is about mating, so any mate that is as fast counts.
  const isMateSpot = s => s.m[s.m.length - 1].endsWith('#');
  const uciOf = m => m.from + m.to + (m.promotion || '');

  function tryMove(from, to) {
    const r = run;
    if (r.busy || r.solved) return;
    const probe = new Core.Chess(r.game.fen()), played = probe.move({ from, to, promotion: 'q' });
    if (!played) return;
    const mate = isMateSpot(r.spot), want = r.spot.m[r.ply], last = r.spot.m.length - r.ply <= 1;
    // Before the last move of a mate, another move has no saved reply, so Stockfish takes over.
    const saved = !r.off && (mate && !last ? played.san === want : Core.spotAccepts(want, played.san, r.ply ? [] : r.spot.also));
    if (!saved && !(mate && played.san.endsWith('#'))) {
      const left = r.off ? r.left : Math.ceil((r.spot.m.length - r.ply) / 2); // your moves to mate
      if (mate && left > 1) return void checkMate(r, played, left);
      miss();
      if (mate) r.verdict = { text: played.san + ' is not mate.', kind: 'no' };
      else judge(r, r.game.fen(), played);
      return render();
    }
    r.game.move(played.san); r.ply++; r.hint = null; r.verdict = null; selected = null;
    if (r.ply >= r.spot.m.length || r.game.game_over()) { solved(); return render(); }
    r.busy = true; render();
    setTimeout(() => {
      if (run !== r) return;
      const reply = r.game.move(r.spot.m[r.ply++]);
      r.busy = false; render(); slide($('spotBoard'), reply);
    }, 300);
  }

  // Does this other move still mate within the moves you have left? If so, play on from it.
  async function checkMate(r, played, left) {
    const fen = r.game.fen();
    r.game.move(played.san); r.busy = true; r.hint = null; selected = null;
    r.verdict = { text: 'Checking ' + played.san + '…', kind: '' };
    render();
    const line = (await search(fen, 1, MATE_MS, uciOf(played)))?.[0];
    if (run !== r) return;
    const mates = line?.type === 'mate' && line.value > 0;
    let reply = null;
    if (mates && line.value <= left) {
      reply = line.pv[1] || (await search(r.game.fen(), 1, MATE_MS))?.[0]?.pv[0];
      if (run !== r) return;
    }
    r.busy = false;
    if (reply) {
      r.off = true; r.left = left - 1; r.ply += 2; r.verdict = null;
      const moved = r.game.move({ from: reply.slice(0, 2), to: reply.slice(2, 4), promotion: reply[4] });
      render(); return slide($('spotBoard'), moved);
    }
    r.game.undo();
    if (!line || (mates && line.value <= left)) r.verdict = { text: 'Stockfish could not check ' + played.san + '. Try again.', kind: '' };
    else {
      miss();
      r.verdict = { text: played.san + (mates ? ' mates in ' + line.value + ', but there is a mate in ' + left + '.' : ' does not force mate in ' + left + '.'), kind: 'no' };
    }
    render();
  }

  async function judge(r, fen, played) {
    const verdict = r.verdict = { text: 'Checking ' + played.san + '…', kind: '' };
    const found = await Builder.judge(fen, played.from + played.to + (played.promotion || ''), search);
    if (run !== r || r.verdict !== verdict) return;
    if (!found) verdict.text = 'Stockfish could not check ' + played.san + '.';
    else {
      verdict.kind = found.ok ? 'ok' : 'no';
      verdict.text = found.ok ? played.san + ' is good too, but find the saved move.'
        : found.top >= 100 && found.own < 100 ? played.san + ' misses the forced mate.' : played.san + ' is not good enough.';
    }
    render();
  }

  function openSandbox() {
    if (run.busy) return; // their reply is on its way
    clearTimeout(moveOn);
    const shown = run.look === null ? run : run.past[run.look];
    if (shown === run && !run.solved) run.peeked = true;
    spotSandbox(shown.spot, shown.game.history());
  }

  // Back shows finished spots with their answers. The spot you are on waits as you left it.
  function lookBack() {
    if (run.busy) return;
    clearTimeout(moveOn);
    run.look = (run.look === null ? run.past.length : run.look) - 1;
    selected = null;
    render();
  }

  function forward() {
    if (run.look === null) return next();
    run.look = run.look + 1 < run.past.length ? run.look + 1 : null;
    selected = null;
    render();
  }

  function renderRun() {
    const looking = run.look !== null, shown = looking ? run.past[run.look] : run;
    const s = shown.spot, v = looking ? null : run.verdict, done = looking || run.solved;
    $('spotMessage').textContent = looking ? 'Looking back at an earlier spot.' : run.solved ? (run.missed ? 'Got it. It will come back.' : run.peeked ? 'Solved. Still due, since you used the sandbox first.' : 'Solved.')
      : sideName(s.c) + ' to move: find it' + (run.total > 1 ? ' (' + (run.done + 1) + ' of ' + run.total + ')' : '');
    const last = shown.game.history({ verbose: true }).pop();
    drawBoard($('spotBoard'), shown.game, tryMove, looking ? null : run.hint, done || run.busy, last ? [last.from, last.to] : [], s.c);
    $('spotVerdict').hidden = !v || run.solved;
    if (v) { $('spotVerdict').textContent = v.text; $('spotVerdict').className = v.kind; }
    $('spotPrevious').disabled = run.busy || (looking ? run.look === 0 : !run.past.length);
    $('spotShow').hidden = done;
    $('spotAgain').hidden = !done;
    $('spotAgain').textContent = looking || run.queue.length ? 'Next spot' : 'Finish';
    $('spotAfter').textContent = done
      ? [shown.off ? 'Your mate: ' + numberedFrom(s.fen, shown.game.history()) + '\nSaved line: ' + numberedFrom(s.fen, s.m) : numberedFrom(s.fen, s.m), s.played && s.played !== s.m[0] ? 'In the game you played ' + s.played + '.' : '', s.note].filter(Boolean).join('\n')
      : '';
  }

  // ---------- frame ----------
  function wire() {
    wired = true;
    $('spotNew').onclick = newSpot;
    $('spotDue').onclick = () => start(shuffled(all().filter(due)));
    $('spotAll').onclick = () => start(shuffled(all()));
    $('spotLoad').onclick = loadGame;
    $('spotPrev').onclick = () => { add.n--; said = ''; selected = null; render(); };
    $('spotNext').onclick = () => { add.n++; said = ''; selected = null; render(); };
    $('spotHere').onclick = () => pickSpot(add.n);
    $('spotUndo').onclick = () => {
      if (add.answer.moves.length) add.answer.moves.pop();
      else add.answer = null; // the board stays on the move you picked
      said = ''; selected = null; render();
    };
    $('spotBest').onclick = engineMove;
    $('spotSave').onclick = saveSpot;
    $('spotStop').onclick = () => { clearTimeout(moveOn); if (run) run = null; else add = null; selected = null; render(); };
    $('spotShow').onclick = () => { if (!run.busy) { miss(); render(); } };
    $('spotAgain').onclick = forward;
    $('spotPrevious').onclick = lookBack;
    $('spotSandbox').onclick = openSandbox;
  }

  function render_() {
    if (!wired) wire();
    if (run && !all().some(s => Core.spotId(s) === Core.spotId(run.spot))) run = null; // a restore replaced it
    $('spotHome').hidden = !!(add || run);
    $('spotStage').hidden = !(add || run);
    $('spotAddBox').hidden = !add || !!run;
    $('spotRunBox').hidden = !run;
    if (run) $('pasteBox').hidden = true; // renderAdd decides this while adding
    $('spotStop').textContent = run ? 'Stop' : 'Done';
    if (run) renderRun();
    else if (add) renderAdd();
    else renderHome();
  }

  return { render: render_, open: () => !!(add || run) };
})();
