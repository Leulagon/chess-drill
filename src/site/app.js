// Screen code: the board, the three tabs, and what taps do.
const { parseMoves, parseGames, cardsFor, changedCards, conflicts, addLine, isDue, grade, numbered, practiceGrade, lineStatus, addRun, recentRuns, weakLines } = Core;
const $ = id => document.getElementById(id);
function pieceImage(p) {
  const img = el('img');
  img.src = PIECES[p.color + p.type];
  img.alt = '';
  img.draggable = false;
  return img;
}

let ready = false, tab = 'drill', color = 'w';
let drill = null;                       // the line being practised
let editor = { game: new window.Chess(), index: null };
let selected = null;

const lines = () => Store.get().repertoire || [];
const mineLines = () => lines().map((l, i) => ({ l, i })).filter(x => x.l.c === color);
// The opening chosen on the Drill tab, for each colour. '' is all of them.
const picked = { w: '', b: '' };
const openingList = () => Tree.openings(mineLines().map(x => ({ m: x.l.m, i: x.i })), color);
function openingLines() {
  const chosen = picked[color] && openingList().find(o => o.name === picked[color]);
  return chosen ? mineLines().filter(x => chosen.ids.includes(x.i)) : mineLines();
}
// A branch tapped in that opening's tree, as the moves leading to its end. '' is the whole opening.
const branchPick = { w: '', b: '' };
const unfolded = new Map(); // branches you have opened or closed; only the first level starts open
const under = (path, x) => (x.l.m + ' ').startsWith(path + ' ');
function drillLines() {
  const all = openingLines(), path = branchPick[color];
  return path ? all.filter(x => under(path, x)) : all;
}

// The chosen opening as a tree. Tap a branch and the buttons above use only the lines under it.
function renderPickTree() {
  const box = $('pickTree');
  box.textContent = '';
  box.hidden = !!drill?.line || !picked[color];
  if (box.hidden) return;
  const draw = (b, before, depth) => {
    const moves = before.concat(b.moves), path = moves.join(' '), key = color + '|' + picked[color] + '|' + path;
    const fork = b.kids.length > 0, open = fork && (unfolded.get(key) ?? depth === 0);
    const row = el('div', undefined, 'pick');
    row.style.marginLeft = Math.min(depth, 6) * 10 + 'px';
    const fold = el('button', open ? '▾' : '▸', 'fold');
    fold.disabled = !fork;
    fold.setAttribute('aria-label', open ? 'Close branch' : 'Open branch');
    if (fork) { fold.setAttribute('aria-expanded', open); fold.onclick = () => { unfolded.set(key, !open); render(); }; }
    const choose = el('button', undefined, 'choose');
    if (b.names.length) choose.appendChild(el('strong', b.names[b.names.length - 1] + ' ')); // the most specific name
    choose.appendChild(el('span', Tree.moveText(b.moves, b.ply)));
    choose.appendChild(el('span', ' · ' + b.count + (b.count === 1 ? ' line' : ' lines'), 'muted'));
    choose.setAttribute('aria-pressed', branchPick[color] === path);
    choose.onclick = () => {
      branchPick[color] = branchPick[color] === path ? '' : path;
      if (fork && branchPick[color]) unfolded.set(key, true);
      render();
    };
    row.append(fold, choose);
    box.appendChild(row);
    if (open) b.kids.forEach(k => draw(k, moves, depth + 1));
  };
  box.appendChild(el('p', 'Tap a branch to practice only the lines under it. Tap it again for the whole opening.', 'muted'));
  Tree.build(openingLines().map(x => ({ m: x.l.m, i: x.i })), color).forEach(b => draw(b, [], 0));
}

function el(tag, text, cls) {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}

// ---------- drag and drop ----------
// Built on pointer events, which work for both fingers and mouse (the browser's own
// drag and drop does not work well on phones). Tapping still works as before.
let drag = null, justDragged = false;

function startDrag(e, box, game, onMove, from) {
  if (drag || e.button > 0) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY, source: e.currentTarget, box, game, onMove, from, ghost: null };
}

function moveGhost(e) {
  drag.ghost.style.left = e.clientX + 'px';
  drag.ghost.style.top = e.clientY + 'px';
}

addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return; // still a tap
    const p = drag.game.get(drag.from), size = drag.source.getBoundingClientRect().width;
    drag.ghost = pieceImage(p);
    drag.ghost.className = 'ghost';
    drag.ghost.style.width = drag.ghost.style.height = size * 1.3 + 'px';
    document.body.appendChild(drag.ghost);
    const targets = drag.game.moves({ square: drag.from, verbose: true }).map(m => m.to);
    for (const b of drag.box.children) {
      const sq = b.getAttribute('aria-label');
      b.classList.toggle('sel', sq === drag.from);
      b.classList.toggle('target', targets.includes(sq));
    }
    drag.source.classList.add('lifted');
  }
  moveGhost(e);
});

function endDrag(e, cancelled) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  if (!d.ghost) return; // it was a tap, so the click handler deals with it
  d.ghost.remove();
  justDragged = true;
  setTimeout(() => { justDragged = false; }, 0);
  selected = null;
  const to = cancelled ? null : document.elementFromPoint(e.clientX, e.clientY)?.closest('.sq');
  const sq = to && d.box.contains(to) ? to.getAttribute('aria-label') : null;
  if (sq && d.game.moves({ square: d.from, verbose: true }).some(m => m.to === sq)) d.onMove(d.from, sq);
  render(); // put the board back in a clean state
}
addEventListener('pointerup', e => endDrag(e, false));
addEventListener('pointercancel', e => endDrag(e, true));

// The 64 squares are made once and then updated. Rebuilding them on every move made
// the pieces flicker, and an animation needs squares that stay put.
function drawBoard(box, game, onMove, hint, locked, last = [], side = color) {
  const files = side === 'w' ? 'abcdefgh' : 'hgfedcba';
  const ranks = side === 'w' ? '87654321' : '12345678';
  if (box.dataset.color !== side) {
    box.textContent = '';
    for (let i = 0; i < 64; i++) box.appendChild(el('button'));
    box.dataset.color = side;
  }
  box.querySelector('.arrow:not(.engine)')?.remove();
  const targets = selected ? game.moves({ square: selected, verbose: true }).map(m => m.to) : [];
  let i = 0;
  for (const r of ranks) for (const f of files) {
    const sq = f + r, p = game.get(sq), b = box.children[i++];
    b.className = 'sq ' + (('abcdefgh'.indexOf(f) + +r) % 2 ? 'dark' : 'light');
    b.setAttribute('aria-label', sq);
    const code = p ? p.color + p.type : '';
    if (b.dataset.piece !== code || b.querySelector('.taken')) {
      b.textContent = '';
      if (p) b.appendChild(pieceImage(p));
      b.dataset.piece = code;
    }
    if (sq === selected) b.classList.add('sel');
    if (targets.includes(sq)) b.classList.add('target');
    const movable = !locked && p && p.color === game.turn();
    if (last.includes(sq)) b.classList.add('last');
    if (movable) b.classList.add('movable');
    b.onpointerdown = movable ? e => startDrag(e, box, game, onMove, sq) : null;
    b.onclick = () => {
      if (justDragged) return;
      if (selected && targets.includes(sq)) { const from = selected; selected = null; onMove(from, sq); }
      else { selected = movable ? sq : null; drawBoard(box, game, onMove, hint, locked, last, side); }
    };
  }
  if (hint) box.appendChild(arrow(hint[0], hint[1], side));
}

// An arrow from one square to another, drawn over the board (one square = 1 unit).
// A knight's arrow goes the long way first and then turns 90 degrees.
function arrow(from, to, side = color) {
  const centre = sq => {
    const x = sq.charCodeAt(0) - 97, y = 8 - Number(sq[1]);
    return side === 'w' ? [x + 0.5, y + 0.5] : [7.5 - x, 7.5 - y];
  };
  const a = centre(from), b = centre(to);
  const dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]);
  const knight = (dx === 1 && dy === 2) || (dx === 2 && dy === 1);
  const corner = knight ? (dx === 2 ? [b[0], a[1]] : [a[0], b[1]]) : null;
  const last = corner || a; // where the final straight part starts
  const len = Math.hypot(b[0] - last[0], b[1] - last[1]);
  const ux = (b[0] - last[0]) / len, uy = (b[1] - last[1]) / len;
  const tip = [b[0] + ux * 0.15, b[1] + uy * 0.15];
  const base = [tip[0] - ux * 0.45, tip[1] - uy * 0.45];
  const svg = (name, attrs) => {
    const e = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    return e;
  };
  const out = svg('svg', { viewBox: '0 0 8 8', class: 'arrow', 'aria-label': 'Play ' + from + ' to ' + to });
  out.append(
    svg('polyline', { points: [a, corner, base].filter(Boolean).join(' '), fill: 'none', stroke: 'currentColor', 'stroke-width': 0.18 }),
    svg('polygon', { points: [tip, [base[0] - uy * 0.28, base[1] + ux * 0.28], [base[0] + uy * 0.28, base[1] - ux * 0.28]].join(' '), fill: 'currentColor' })
  );
  return out;
}

// Slide a piece that has just been moved from its old square to its new one.
function slide(box, m) {
  const at = sq => box.querySelector('[aria-label="' + sq + '"]');
  const rank = m.to[1], paths = [[m.from, m.to]];
  if (m.flags.includes('k')) paths.push(['h' + rank, 'f' + rank]); // castling moves the rook too
  if (m.flags.includes('q')) paths.push(['a' + rank, 'd' + rank]);
  let taken = null;
  if (m.captured) { // keep the captured piece visible until the other one arrives
    taken = pieceImage({ color: m.color === 'w' ? 'b' : 'w', type: m.captured });
    taken.className = 'taken';
    at(m.flags.includes('e') ? m.to[0] + m.from[1] : m.to).appendChild(taken);
  }
  for (const [from, to] of paths) {
    const img = at(to).querySelector('img:not(.taken)');
    if (!img) continue;
    const a = at(from).getBoundingClientRect(), b = at(to).getBoundingClientRect();
    img.classList.add('moving');
    const run = img.animate(
      [{ transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px)' }, { transform: 'none' }],
      { duration: SLIDE_MS, easing: 'cubic-bezier(.4, 0, .2, 1)' });
    run.onfinish = run.oncancel = () => { img.classList.remove('moving'); taken?.remove(); };
  }
}
const SLIDE_MS = 300;

// ---------- drill ----------
// Schedule a first answer and keep a log of it (FSRS can later be fitted to the log).
function record(id, correct) {
  const progress = Store.get().progress, now = Date.now();
  const next = (drill?.practice ? practiceGrade : grade)(progress, id, correct, now);
  if (next === progress[id]) return;
  Store.save('progress', { ...progress, [id]: next }).catch(() => {}); // status line shows it
  Store.log([id, now, correct ? 3 : 1].join(',')); // 3 = Good, 1 = Again
}

function lineHasDue(l) { return cardsFor(l).some(c => isDue(Store.get().progress, c.id, Date.now())); }

const shuffled = list => list.slice().sort(() => Math.random() - 0.5);

function startSession(all) {
  const queue = shuffled(drillLines().map(x => x.l).filter(l => all || lineHasDue(l)));
  drill = { queue, all, done: 0, retry: new Set() };
  nextLine();
}

// Extra reps, whether or not anything is due. mode: 'single' (picked on the Lines tab),
// 'random' (never runs out) or 'weak' (your most-missed lines, worst first).
const WEAK_COUNT = 10;
const weakest = () => weakLines(drillLines().map(x => x.l), Store.get().stats, Store.get().progress).slice(0, WEAK_COUNT);

function startPractice(mode, queue) {
  drill = { queue, all: true, done: 0, retry: new Set(), practice: true, mode, total: queue.length };
  tab = 'drill';
  nextLine();
}

function turnMessage() {
  if (drill.mode === 'random') return 'Random line: your move';
  if (drill.mode === 'weak') return drill.repeat ? 'Again, until clean: your move'
    : 'Weak line ' + (drill.done + 1 - drill.repeats) + ' of ' + drill.total + ': your move';
  return drill.practice ? 'Extra reps: your move' : 'Your move';
}

function nextLine() {
  if (drill.mode === 'random' && !drill.queue.length) {
    drill.queue = shuffled(drillLines().map(x => x.l));
    // Don't start the new round with the line you just played.
    if (drill.queue.length > 1 && drill.queue[0] === drill.line) drill.queue.push(drill.queue.shift());
  }
  let line = drill.queue.shift();
  while (line && !drill.all && !drill.retry.has(line) && !lineHasDue(line)) line = drill.queue.shift(); // already covered
  if (!line) { drill.line = null; return render(); }
  const repeat = drill.retry.delete(line); // an immediate second go after a miss
  drill.repeats = (drill.repeats || 0) + (repeat ? 1 : 0);
  Object.assign(drill, {
    line, moves: line.m.split(' '), cards: new Map(cardsFor(line).map(c => [c.ply, c])),
    game: new Chess(), ply: 0, missed: false, redo: false, repeat, helped: false, busy: false,
    peeked: false, hold: false
  });
  drill.message = turnMessage();
  selected = null;
  advice = view = sandbox = null;
  clearSwap();
  drill.tried = null;
  closeExplain();
  opponent();
}

// One result per run of a line, for "how often do I miss this". Immediate repeats don't count.
function recordRun(missed) {
  if (drill.repeat) return;
  Store.save('stats', addRun(Store.get().stats, drill.line, missed)).catch(() => {}); // status line shows it
}

function opponent() { // play their moves until it is your turn
  const d = drill, line = d.line;
  if (d.ply >= d.moves.length) return finishLine();
  if (d.game.turn() === color) { d.busy = false; return render(); }
  d.busy = true; render();
  setTimeout(() => {
    if (drill !== d || d.line !== line) return;
    const move = d.game.move(d.moves[d.ply++]);
    opponent();
    if (!view && !sandbox) slide($('board'), move);
  }, 300);
}

function finishLine() {
  drill.done++;
  if (!drill.redo && !drill.helped) recordRun(false); // a miss was already recorded when it happened
  drill.prev = drill.moves.slice(); // so Back still works after moving on
  if (drill.redo) { drill.retry.add(drill.line); drill.queue.push(drill.line); } // missed lines come back
  // A finished practice line stays on screen, offering another go.
  if (view || explain || sandbox || (drill.mode === 'single' && !drill.queue.length)) drill.hold = true;
  drill.busy = true; drill.message = 'Line complete'; render();
  const d = drill, line = d.line;
  setTimeout(() => { if (drill === d && d.line === line && !d.hold) nextLine(); }, 900);
}

function tryMove(from, to) {
  const d = drill;
  if (d.busy || view || sandbox || explain?.editing) return;
  const want = d.moves[d.ply];
  const expected = d.game.moves({ verbose: true }).find(m => m.san === want);
  const id = d.cards.get(d.ply).id;
  if (expected && expected.from === from && expected.to === to) {
    if (!d.missed && !d.peeked) record(id, true); // a move made after asking Stockfish earns no credit
    if (d.peeked) d.helped = true;
    if (!d.missed) d.verdict = null; // keep it while you play the move the arrow shows
    d.game.move(want); d.ply++; d.missed = false; d.peeked = false;
    opponent();
  } else {
    if (!d.missed) record(id, false);
    if (!d.redo) recordRun(true);
    const played = d.game.moves({ verbose: true }).find(m => m.from === from && m.to === to);
    d.tried = { at: d.game.history().join(' '), san: played.san }; // may be the move you would rather play
    judgeTried(d, d.game.fen(), from + to + (played.promotion || ''), moveName([...d.game.history(), played.san]));
    d.missed = true; d.redo = true; // the arrow shows the right move
    d.hint = [expected.from, expected.to];
    render();
  }
}

// A move tried while looking back. It is only judged: your schedule does not change.
function tryPast(from, to) {
  const at = spot();
  if (!at || explain?.editing) return;
  const game = new Chess();
  at.moves.forEach(m => game.move(m));
  const fen = game.fen(), move = game.move({ from, to, promotion: 'q' });
  if (!move) return;
  const name = moveName([...at.moves, move.san]);
  if (move.san === at.old) {
    drill.tried = null;
    drill.verdict = { text: name + ' is your saved move.', kind: 'ok' };
  } else {
    drill.tried = { at: at.moves.join(' '), san: move.san };
    judgeTried(drill, fen, from + to + (move.promotion || ''), name);
  }
  render();
}

// Say whether the move you tried would also have been fine.
async function judgeTried(d, fen, uci, name) {
  const verdict = d.verdict = { text: 'Checking ' + name + '…', kind: '' };
  const search = (at, howMany, ms, only) => engineQueue = engineQueue.then(() => new Promise(resolve => {
    if (d.verdict !== verdict) return resolve(null); // no longer wanted
    explainEngine.analyse(at, r => r.done && resolve(r.lines), () => resolve(null), ms, howMany, only);
  }));
  const found = await Builder.judge(fen, uci, search);
  if (drill !== d || d.verdict !== verdict) return;
  if (!found) verdict.text = 'Stockfish could not check ' + name + '.';
  else {
    const game = new Chess(fen), best = play(game, found.best).san;
    const behind = found.top >= 100 ? 'it misses a forced mate (' + best + ')'
      : found.own <= -100 ? 'it allows a forced mate'
      : found.cost < 0.05 ? 'it is as good as Stockfish\'s best'
      : 'about ' + found.cost.toFixed(1) + ' pawns behind ' + best;
    verdict.kind = found.ok ? 'ok' : 'no';
    verdict.text = name + (found.ok ? ' is acceptable: ' : ' is not acceptable: ') + behind +
      (found.ok && found.cost >= 0.8 ? ', but it barely changes your winning chances.' : '.');
  }
  renderVerdict();
}

function renderVerdict() {
  const v = drill?.line && drill.verdict;
  $('verdict').hidden = !v;
  if (!v) return;
  $('verdict').textContent = v.text;
  $('verdict').className = v.kind;
}

function renderDrill() {
  const playing = drill && drill.line;
  $('board').hidden = !playing;
  $('drillStart').hidden = !!playing;
  $('openingSel').hidden = !!playing || !mineLines().length;
  $('drillStop').hidden = !playing;
  if (playing) $('pickTree').hidden = true;
  if (!playing) clearSwap();
  $('switch').hidden = !swap;
  document.body.classList.toggle('swapping', !!swap);
  renderVerdict();
  // Folded away until you want it, and only ever names what has been played, so it gives nothing away.
  const named = !!playing && !swap && !drill.spot;
  $('openingName').hidden = !named;
  if (named) {
    const moves = shown().moves;
    $('openingText').textContent = Tree.nameAt(moves) || (moves.length ? 'No name for this one' : 'No moves yet');
  }
  if (swap) return renderSwap();
  if (playing) {
    const now = shown();
    const last = view || explain || sandbox ? now.game.history({ verbose: true }).pop() : null;
    const past = view && !sandbox ? spot() : null;
    drawBoard($('board'), now.game, sandbox ? sandboxMove : past ? tryPast : tryMove,
      !view && !sandbox && drill.missed ? drill.hint : null,
      (!!view && !sandbox && !past) || !!explain?.editing, last ? [last.from, last.to] : []);
    $('message').textContent = sandbox ? sandbox.note || 'Sandbox: you move both sides.'
      : view ? (past ? lookingBack(now).replace('Looking back: after', 'After') + '. Try a move.' : lookingBack(now)) : drill.message;
    $('history').textContent = notation(now.moves);
  } else {
    $('history').textContent = '';
    const list = openingList(), sel = $('openingSel');
    if (!list.some(o => o.name === picked[color])) picked[color] = ''; // its lines are gone
    if (!picked[color] || !openingLines().some(x => under(branchPick[color], x))) branchPick[color] = '';
    sel.textContent = '';
    for (const o of [{ name: '', ids: mineLines() }, ...list]) {
      const option = el('option', (o.name || 'All openings') + ' (' + o.ids.length + ')');
      option.value = o.name;
      sel.appendChild(option);
    }
    sel.value = picked[color];
    const pool = drillLines(), due = pool.filter(x => lineHasDue(x.l)).length;
    const n = pool.length, what = branchPick[color] ? 'selected ' : picked[color] ? picked[color] + ' ' : '';
    $('message').textContent = !n ? 'No lines for this color yet. Use Add.'
      : due ? due + ' of ' + n + ' ' + what + 'lines have moves due.' : 'Nothing due. ' + n + ' ' + what + 'lines saved.';
    $('dueBtn').disabled = !due;
    $('allBtn').disabled = !n;
    $('randomBtn').disabled = !n;
    const weak = weakest().length;
    $('weakBtn').disabled = !weak;
    $('weakBtn').textContent = weak ? 'Weak lines (' + weak + ')' : 'Weak lines';
    renderPickTree();
  }
  $('engineBtn').hidden = $('barBtn').hidden = $('stepRow').hidden = !playing;
  renderSwitchButton();
  if (!playing) view = sandbox = null;
  $('nextBtn').hidden = !(playing && drill.hold && !sandbox);
  $('nextBtn').textContent = drill?.mode === 'single' && !drill.queue.length ? 'Drill again' : 'Next line';
  $('sandboxBtn').hidden = !playing;
  $('sandboxBtn').setAttribute('aria-pressed', !!sandbox);
  $('drillStop').textContent = sandbox ? 'Exit sandbox' : 'Stop';
  const fen = playing ? shown().game.fen() : null;
  // In the sandbox the Stockfish list follows the board, and the explanation you opened stays.
  if (advice && advice.fen !== fen) advice = sandbox ? { fen, pick: 0 } : null;
  if (explain && explain.fen !== fen && !sandbox) closeExplain();
  syncEngine();
  renderSteps();
  renderExplain();
  renderReplies();
}

// ---------- looking back ----------
let view = null; // { previous: bool, n: moves shown } while looking at an earlier position

// A game after these moves, from wherever the drill starts: move one, or a spot's position.
function replayed(moves) {
  const game = new Chess(drill?.fen);
  moves.forEach(m => game.move(m));
  return game;
}
// Half-moves played before that starting position, so that move numbers come out right.
function pliesBefore() {
  if (!drill?.fen) return 0;
  const f = drill.fen.split(' ');
  return (Number(f[5]) - 1) * 2 + (f[1] === 'b' ? 1 : 0);
}
function notation(moves) { // "11. Nb5 Bf5", or "11... Bf5" when Black is first
  const before = pliesBefore();
  return moves.map((m, i) => {
    const ply = before + i;
    return (ply % 2 ? (i ? '' : (ply + 1) / 2 + '... ') : (ply / 2 + 1) + '. ') + m;
  }).join(' ');
}

// The position on the board, and the moves that led to it.
function shown() {
  if (sandbox) {
    const moves = sandbox.moves.slice(0, sandbox.n);
    return { game: replayed(moves), moves };
  }
  if (!view) return { game: drill.game, moves: drill.game.history() };
  const moves = (view.previous ? drill.prev : drill.game.history()).slice(0, view.n);
  const game = new Chess();
  moves.forEach(m => game.move(m));
  return { game, moves };
}

const moveName = moves => {
  const n = pliesBefore() + moves.length;
  return Math.ceil(n / 2) + (n % 2 ? '. ' : '... ') + moves[moves.length - 1];
};

function lookingBack(now) {
  const where = view.previous ? ' of the previous line' : '';
  return 'Looking back: ' + (now.moves.length ? 'after ' + moveName(now.moves) : 'the start') + where;
}

const lineOver = () => drill.ply >= drill.moves.length;

// Keep a finished line on screen while you are still looking at it.
function holdLine() {
  if (lineOver()) { drill.hold = true; $('nextBtn').hidden = false; }
}

function stepBack() {
  if (sandbox) {
    stopRun();
    if (sandbox.n > 0) sandbox.n--;
    selected = null;
    return render();
  }
  drill.verdict = null;
  const at = view || { previous: false, n: drill.game.history().length };
  if (at.n > 0) view = { previous: at.previous, n: at.n - 1 };
  else if (!at.previous && drill.prev) view = { previous: true, n: drill.prev.length };
  else return;
  holdLine();
  selected = null;
  render();
}

function stepForward() {
  if (sandbox) {
    stopRun();
    if (sandbox.n < sandbox.moves.length) sandbox.n++;
    selected = null;
    return render();
  }
  if (!view) return;
  drill.verdict = null;
  const live = drill.game.history().length;
  if (view.previous && view.n < drill.prev.length) view = { previous: true, n: view.n + 1 };
  else {
    const n = view.previous ? 0 : view.n + 1;
    view = n >= live ? null : { previous: false, n };
  }
  selected = null;
  render();
}

function renderSteps() {
  if (!drill || !drill.line) return;
  const { moves } = shown();
  const at = view || { previous: false, n: moves.length };
  $('backBtn').disabled = at.n === 0 && (at.previous || !drill.prev);
  $('forwardBtn').disabled = !view;
  if (sandbox) {
    $('backBtn').disabled = sandbox.n === 0;
    $('forwardBtn').disabled = sandbox.n >= sandbox.moves.length;
  }
  const editing = !!explain?.editing;
  $('explainBtn').disabled = !moves.length || editing;
  $('nextBtn').disabled = editing;
  if (editing) $('backBtn').disabled = $('forwardBtn').disabled = true;
  $('explainBtn').textContent = explain ? 'Hide' : moves.length ? 'Explain ' + moveName(moves) : 'Explain';
}

// ---------- sandbox ----------
// Try ideas from any position, moving both sides. Nothing here counts toward the schedule.
let sandbox = null; // { moves, n: moves shown, origin, anchor: where reply lines start, run, reply, note }
const PLAY_PLIES = 8, PLAY_PAUSE_MS = 650;
const REPLIES = { sf: 'Stockfish', 1100: 'Maia 1100', 1800: 'Maia 1800', 2300: 'Maia 2300' };
const answers = new Map(); // reply + position -> the move chosen there, so a line replays the same way
const wait = ms => new Promise(done => setTimeout(done, ms));

function enterSandbox() {
  const d = drill;
  if (!d || !d.line) return false;
  if (sandbox) return true;
  if (!view && d.busy && !lineOver()) return false; // the opponent is about to move
  const now = shown();
  if (!lineOver()) d.peeked = true; // you could try the answer in here
  holdLine();
  selected = null;
  const n = now.moves.length;
  sandbox = { moves: now.moves.slice(), n, origin: n, anchor: n, run: null, reply: null, note: '' };
  return true;
}

function toggleSandbox() {
  if (sandbox) return exitSandbox();
  if (enterSandbox()) render();
}

function exitSandbox() {
  if (drill?.spot) return drill.leave();
  sandbox = null; selected = null; render();
}

// The same sandbox, opened on a spot. It borrows the drill screen and hands it back on exit.
function spotSandbox(spot, moves) {
  const back = { drill, color };
  const leave = () => {
    Engine.stop(); analysis = null;
    ({ drill, color } = back);
    sandbox = advice = null; selected = null; tab = 'spots';
    closeExplain();
    render();
    scrollTo(0, 0);
  };
  color = spot.c; tab = 'drill'; selected = null; view = advice = null;
  clearSwap(); closeExplain();
  // line, moves and ply only tell the drill screen that something is in progress
  drill = { spot, leave, fen: spot.fen, line: { c: spot.c, m: '' }, moves: [''], ply: 0, missed: true, game: new Chess(spot.fen) };
  const n = moves.length;
  sandbox = { moves: moves.slice(), n, origin: n, anchor: n, run: null, reply: null, note: '' };
  render();
  scrollTo(0, 0);
}

// Stop any line that is playing and return to plain sandbox.
function stopRun() { sandbox.run = null; sandbox.note = ''; }

function sandboxMove(from, to) {
  stopRun();
  const move = shown().game.move({ from, to, promotion: 'q' });
  if (!move) return;
  sandbox.moves = sandbox.moves.slice(0, sandbox.n).concat(move.san);
  sandbox.n++;
  sandbox.anchor = sandbox.n; // reply lines now start from your position
  sandbox.reply = null;
  render();
}

function startOver() {
  stopRun();
  sandbox.n = sandbox.anchor = sandbox.origin;
  sandbox.moves = sandbox.moves.slice(0, sandbox.origin);
  sandbox.reply = null;
  selected = null;
  render();
}

// Stockfish's choice for a position, or null if it is unavailable.
function engineBest(fen, wanted) {
  return engineQueue = engineQueue.then(() => new Promise(resolve => {
    if (wanted && !wanted()) return resolve(null);
    explainEngine.analyse(fen, r => r.done && resolve(r.lines[0]?.pv[0] || null), () => resolve(null), 700);
  }));
}

// The move a reply makes here, as { uci, share } (share: how often Maia's players choose it).
async function answer(kind, fen, wanted) {
  const key = kind + '|' + fen;
  if (answers.has(key)) return answers.get(key);
  let found;
  if (kind === 'sf') { const uci = await engineBest(fen, wanted); found = uci && { uci }; }
  else found = await Maia.best(fen, Number(kind));
  if (found) answers.set(key, found);
  return found;
}

const play = (game, uci) => game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// Show the plan: your moves come from your saved lines, then Stockfish. Theirs from the chosen reply.
async function playOut(kind) {
  if (!enterSandbox()) return;
  const run = {};
  const saved = new Map(mineLines().flatMap(x => cardsFor(x.l)).map(c => [c.key, c.san]));
  if (drill.spot) { // on a spot, your saved answer comes first
    const game = new Chess(drill.spot.fen);
    for (const san of drill.spot.m) {
      if (game.turn() === color) saved.set(Core.positionKey(game), san);
      game.move(san);
    }
  }
  const loading = () => kind === 'sf' ? 'Stockfish' : REPLIES[kind] + ' (slow the first time)';
  Object.assign(sandbox, { run, reply: kind, n: sandbox.anchor, note: 'Playing it out against ' + loading() + '…' });
  sandbox.moves = sandbox.moves.slice(0, sandbox.anchor);
  selected = null;
  render();
  for (let i = 0; i < PLAY_PLIES; i++) {
    const game = shown().game;
    if (game.game_over()) break;
    const mine = game.turn() === color;
    const known = mine && saved.get(Core.positionKey(game));
    let move = known ? game.move(known) : null;
    if (!move) {
      const who = mine ? 'sf' : kind;
      const found = await answer(who, game.fen());
      if (sandbox?.run !== run) return; // you took over
      if (found) move = play(game, found.uci);
      if (!move) {
        stopRun();
        sandbox.note = (who === 'sf' ? 'Stockfish' : 'Maia') + ' could not load, so the line stopped. Try again.';
        return render();
      }
    }
    sandbox.moves.push(move.san);
    sandbox.n++;
    sandbox.note = 'Playing it out against ' + REPLIES[kind] + '…';
    render();
    slide($('board'), move);
    await wait(PLAY_PAUSE_MS);
    if (sandbox?.run !== run) return;
  }
  sandbox.run = null;
  sandbox.note = 'Line played. Step through it, or try another reply.';
  render();
}

// The reply buttons, each showing the move it would answer with.
let previewing = ''; // the position whose replies are being worked out
function renderReplies() {
  const playing = drill && drill.line;
  $('replies').hidden = !(playing && (sandbox || explain));
  $('resetBtn').hidden = !sandbox;
  if ($('replies').hidden) return;
  // Replies start from the position you set up, not from wherever a played line has got to.
  let game;
  if (sandbox) game = replayed(sandbox.moves.slice(0, sandbox.anchor));
  else game = new Chess(explain.fen);
  const fen = game.fen();
  const theirTurn = game.turn() !== color && !game.game_over();
  // On your turn the first move of a line is yours, so nothing is shown until you ask.
  $('replyNote').textContent = theirTurn ? 'Their likely reply. Tap one to play the plan out.'
    : 'Tap to play the plan out. It starts with your move.';
  for (const b of document.querySelectorAll('[data-reply]')) {
    const found = theirTurn && answers.get(b.dataset.reply + '|' + fen);
    const move = found && play(new Chess(fen), found.uci);
    b.textContent = REPLIES[b.dataset.reply] + (move ? '\n' + move.san + (found.share ? ' ' + Math.round(found.share * 100) + '%' : '') : '');
    b.setAttribute('aria-pressed', sandbox?.reply === b.dataset.reply);
  }
  if (theirTurn && !sandbox?.run && previewing !== fen) preview(fen);
}

async function preview(fen) {
  previewing = fen;
  const wanted = () => previewing === fen;
  for (const kind of Object.keys(REPLIES)) {
    const known = answers.has(kind + '|' + fen);
    const found = await answer(kind, fen, wanted);
    if (!wanted()) return;
    if (found && !known) renderReplies();
  }
}

// ---------- explanations from Claude ----------
// Every finished explanation is saved under the position and move, and shown again from there.
let sample = null;   // the claude.ai "ask Claude" function; stays null when opened as a file
let explain = null;  // { fen, id, card, editing } while the panel is open
const writing = new Map(); // explanations still being written; they finish even if you move on
const explainEngine = createEngine(); // separate, so the eval bar is not interrupted
let engineQueue = Promise.resolve();

window.claude?.use('sample').then(fn => { sample = fn; }).catch(() => {});

const BY_CLAUDE = 'Written by Claude and can be wrong.', BY_YOU = 'Edited by you.';

function closeExplain() { explain = null; }

function renderExplain() {
  $('explain').hidden = !explain;
  if (!explain) return;
  const { card, editing } = explain;
  $('explainText').hidden = editing;
  const elsewhere = sandbox && explain.fen !== shown().game.fen(); // say which move it is about
  $('explainText').textContent = (elsewhere ? card.move + ': ' : '') + (card.text || card.status);
  $('explainNote').textContent = editing ? 'Saving it empty deletes it, so Claude writes a new one next time.' : card.note;
  $('explainNote').hidden = !editing && !card.saved;
  $('explainEdit').hidden = $('saveNoteBtn').hidden = $('cancelNoteBtn').hidden = !editing;
  $('editBtn').hidden = editing || !card.saved;
}

function editExplanation() {
  if (!explain || !explain.card.saved) return;
  explain.editing = true;
  $('explainEdit').value = explain.card.text;
  render(); // locks the board while you type
}

function cancelEdit() {
  if (!explain) return;
  explain.editing = false;
  render();
}

async function saveEdit() {
  const e = explain;
  if (!e || !e.editing) return;
  const text = $('explainEdit').value.trim();
  $('saveNoteBtn').disabled = true;
  try {
    await Store.putNote(e.id, text ? { t: text, move: e.card.move, p: e.card.position, at: Date.now(), edited: true } : null);
    Object.assign(e.card, { text, note: BY_YOU });
    e.editing = false;
    if (!text && explain === e) closeExplain();
    render();
  } catch (error) {
    $('explainNote').textContent = 'Could not save. Your text is still here, so try again.';
  }
  $('saveNoteBtn').disabled = false;
}

function engineLines(fen) { // Stockfish's top lines for a position, or '' if it is unavailable
  return engineQueue = engineQueue.then(() => askForLines(fen));
}

function askForLines(fen) {
  return new Promise(resolve => {
    if (new Chess(fen).game_over()) return resolve('');
    const sign = fen.split(' ')[1] === 'w' ? 1 : -1;
    explainEngine.analyse(fen, result => {
      if (!result.done) return;
      resolve(result.lines.filter(Boolean).map(line => {
        const v = sign * line.value;
        const value = line.type === 'mate' ? (v > 0 ? 'White' : 'Black') + ' mates in ' + Math.abs(v)
          : 'White’s edge ' + (v / 100).toFixed(2);
        return value + ': ' + readable(fen, line.pv);
      }).join('\n'));
    }, () => resolve(''), 1200);
  });
}

async function askExplain() {
  const d = drill;
  if (!d || !d.line) return;
  if (explain) { closeExplain(); return render(); }
  if (!sandbox && !view && d.busy && !lineOver()) return; // the opponent is about to move
  const now = shown();
  if (!now.moves.length) return;
  holdLine();
  const earlier = replayed(now.moves.slice(0, -1));
  const san = now.moves[now.moves.length - 1];
  const position = color + '|' + Core.positionKey(earlier) + '|' + san;
  const id = Core.hash(position).padStart(8, '0');
  const running = writing.get(id);
  const card = running || { text: '', status: 'Looking for a saved explanation…', note: '', saved: false,
    move: moveName(now.moves), position };
  explain = { fen: now.game.fen(), id, card, editing: false };
  render();
  if (running) return;
  writing.set(id, card);
  // Everything the question needs is noted now, because you may move on while it is written.
  const request = {
    learner: color, mover: earlier.turn(), moveName: card.move, history: notation(now.moves),
    beforeFen: earlier.fen(), afterFen: now.game.fen(), san
  };
  try { await writeExplanation(id, card, request); }
  finally { writing.delete(id); }
}

// Keep the panel up to date if it is showing this card.
const refresh = card => { if (explain && explain.card === card) renderExplain(); };

async function writeExplanation(id, card, r) {
  let saved;
  try { saved = await Store.note(id); }
  catch (error) { // do not regenerate: that could overwrite what you saved
    card.status = 'Could not read your saved explanations. Hide this and tap Explain to try again.';
    return refresh(card);
  }
  if (saved && saved.p === card.position) {
    Object.assign(card, { text: saved.t, note: saved.edited ? BY_YOU : BY_CLAUDE, saved: true });
    return refresh(card);
  }
  // claude.ai lends the app its own connection; the web app uses your API key.
  const web = !sample && window.ClaudeWeb, ask = sample || web?.ask;
  const blocked = web ? web.problem() : !ask && 'New explanations need the claude.ai or web version, and this move has no saved one.';
  if (blocked) { card.status = blocked; return refresh(card); }
  card.status = 'Checking with Stockfish…';
  refresh(card);
  const before = await engineLines(r.beforeFen);
  // For the opponent's move, give Claude the score but not your reply, so a saved
  // explanation never gives away the move you are supposed to remember.
  const hideReply = r.mover !== r.learner;
  let after = await engineLines(r.afterFen);
  if (hideReply) after = after.split('\n')[0].split(':')[0];
  card.status = 'Asking Claude… this can take a little while.';
  refresh(card);
  const question = Explain.prompt({ ...r, checked: Explain.facts(Chess, r.beforeFen, r.san), before, after, hideReply });
  try {
    const answer = await ask(question, {
      modelTier: 'default', effort: 'low', cache: false,
      onText: ({ text }) => { card.text = text; refresh(card); }
    });
    card.text = answer.text;
  } catch (error) {
    const why = error.code === 'web' ? error.message
      : error.code === 'not_granted' ? 'Claude is not allowed for this app, so there is no explanation.'
      : error.code === 'rate_limited' ? 'Claude’s usage limit was hit. Try again later.'
      : 'Claude could not answer. Hide this and tap Explain to try again.';
    card.text = error.text ? error.text + '\n' + why : why;
    return refresh(card);
  }
  try {
    await Store.putNote(id, { t: card.text, move: card.move, p: card.position, at: Date.now(), edited: false });
    Object.assign(card, { note: BY_CLAUDE, saved: true });
  } catch (error) {
    card.text += '\n(Not saved. Check your connection.)';
  }
  refresh(card);
}

// ---------- Stockfish ----------
// One analysis of the position on the board, shared by the eval bar and the move list.
let advice = null;   // { fen, pick } while the move list is open
let analysis = null; // { fen, result, error }
const BAR_KEY = 'chessdrill.evalbar';
let barOn = false;
try { barOn = localStorage.getItem(BAR_KEY) === '1'; } catch (e) { /* storage blocked: start off */ }

// Start or stop the engine so that it matches what is on screen.
function syncEngine() {
  const game = drill && drill.line && (barOn || advice) ? shown().game : null;
  const fen = game && !game.game_over() ? game.fen() : null;
  if (!fen) {
    if (analysis) { Engine.stop(); analysis = null; }
  } else if (!analysis || analysis.fen !== fen) {
    const a = analysis = { fen, result: null, error: null };
    Engine.analyse(fen,
      result => { if (analysis === a) { a.result = result; renderEngine(); } },
      error => { if (analysis === a) { a.error = error; renderEngine(); } });
  }
  renderEngine();
}

function toggleBar() {
  barOn = !barOn;
  try { localStorage.setItem(BAR_KEY, barOn ? '1' : '0'); } catch (e) { /* not remembered */ }
  syncEngine();
}

function closeAdvice() { advice = null; syncEngine(); }

function askEngine() {
  const d = drill;
  if (!d || !d.line) return;
  if (advice) return closeAdvice();
  if (!sandbox && !view && d.busy && !lineOver()) return; // the opponent is about to move
  holdLine();
  if (!view && !lineOver()) d.peeked = true;
  advice = { fen: shown().game.fen(), pick: 0 };
  syncEngine();
}

// The bar fills from your side of the board; the number is your edge in pawns.
function renderBar() {
  const bar = $('evalBar'), playing = drill && drill.line;
  $('barBtn').setAttribute('aria-pressed', barOn);
  bar.hidden = !(barOn && playing);
  if (bar.hidden) return;
  bar.dataset.you = color;
  const game = shown().game;
  let share, text;
  if (game.in_checkmate()) { share = game.turn() === color ? 0 : 1; text = '#'; }
  else if (game.game_over()) { share = 0.5; text = '='; }
  else {
    const result = analysis && analysis.fen === game.fen() && analysis.result;
    const best = result && result.lines[0];
    // Until there is a reasonably deep reading, leave the last one up so the bar does not jump.
    if (!best || (result.depth < 8 && !result.done && best.type !== 'mate')) return;
    const v = game.turn() === color ? best.value : -best.value;
    if (best.type === 'mate') { share = v > 0 ? 1 : 0; text = 'M' + Math.abs(v); }
    else { share = 1 / (1 + 10 ** (-v / 400)); text = (v > 0 ? '+' : '') + (v / 100).toFixed(1); }
  }
  $('evalFill').style.width = share * 100 + '%';
  $('evalText').textContent = text;
  $('evalText').className = share >= 0.5 ? 'ahead' : 'behind';
  bar.setAttribute('aria-label', 'Evaluation for you: ' + text);
}

// The score is for the side to move; show it from your side.
function score(line, fen) {
  const v = fen.split(' ')[1] === color ? line.value : -line.value;
  if (line.type === 'mate') return (v > 0 ? 'You mate in ' : 'They mate in ') + Math.abs(v);
  return (v > 0 ? '+' : '') + (v / 100).toFixed(2);
}

function readable(fen, pv) { // engine moves (g1f3) as normal notation (Nf3), numbered
  const game = new Chess(fen), out = [];
  let number = Number(fen.split(' ')[5]);
  for (const uci of pv.slice(0, 6)) {
    const white = game.turn() === 'w';
    const move = game.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    if (!move) break;
    out.push((white ? number + '. ' : out.length ? '' : number + '... ') + move.san);
    if (!white) number++;
  }
  return out.join(' ');
}

function renderEngine() {
  renderBar();
  const board = $('board'), list = $('engineLines');
  board.querySelector('.arrow.engine')?.remove();
  $('engine').hidden = !advice;
  $('engineBtn').textContent = advice ? 'Hide Stockfish' : 'Ask Stockfish';
  if (!advice) { list.textContent = ''; return; }
  const { fen } = advice;
  const current = analysis && analysis.fen === fen ? analysis : null;
  const result = current && current.result, error = current && current.error;
  const over = shown().game.game_over();
  let note = over ? 'The game is over here.' : error ? error
    : !result ? 'Stockfish is thinking…'
    : 'Your edge in pawns, depth ' + result.depth + (result.done ? '' : ', still thinking…');
  if (drill.peeked && !drill.missed) note += '\nYour next move won’t count toward your schedule.';
  $('engineNote').textContent = note;
  const found = result ? result.lines.filter(Boolean) : [];
  // Reuse the buttons so that a tap is not lost while the numbers are updating.
  while (list.children.length > found.length) list.lastChild.remove();
  while (list.children.length < found.length) list.appendChild(el('button'));
  found.forEach((line, i) => {
    const b = list.children[i];
    b.textContent = score(line, fen) + '   ' + readable(fen, line.pv);
    b.setAttribute('aria-pressed', i === advice.pick);
    b.onclick = () => { advice.pick = i; renderEngine(); };
  });
  const picked = found[advice.pick] || found[0];
  if (picked) {
    const svg = arrow(picked.pv[0].slice(0, 2), picked.pv[0].slice(2, 4));
    svg.classList.add('engine');
    svg.setAttribute('aria-label', 'Stockfish: ' + picked.pv[0]);
    board.appendChild(svg);
  }
}

// ---------- lines ----------
// The saved lines as a tree. Tap the end of a branch to drill, edit or delete that line.
const statusOf = i => lineStatus(lines()[i], Store.get().progress, Date.now());
function missNote(i) {
  const { runs, missed } = recentRuns(Store.get().stats, lines()[i]);
  return runs ? ' · missed ' + missed + ' of last ' + runs : '';
}

// "3–14d · 2 due · 1 new": the spread of intervals in a line, then what needs work.
function summary(s) {
  if (s.min === null) return 'not drilled yet';
  return ['every ' + (s.min === s.max ? s.min : s.min + '–' + s.max) + 'd',
    s.due && s.due + ' due', s.fresh && s.fresh + ' new'].filter(Boolean).join(' · ');
}

function lineActions(i) {
  const box = el('div');
  box.appendChild(el('p', numbered(lines()[i].m.split(' ')), 'muted'));
  const drillIt = el('button', 'Drill');
  drillIt.onclick = () => startPractice('single', [lines()[i]]);
  const edit = el('button', 'Edit');
  edit.onclick = () => { clearGenerated(); loadEditor(lines()[i].m.split(' '), i); show('add'); };
  const del = el('button', 'Delete');
  del.onclick = () => {
    if (del.textContent === 'Delete') { del.textContent = 'Tap again to delete'; return; }
    Store.save('repertoire', lines().filter((_, j) => j !== i));
    editor.index = null; drill = null; render();
  };
  box.append(drillIt, edit, del);
  for (const m of statusOf(i).moves) {
    const state = m.days === null ? 'new' : 'every ' + m.days + 'd, ' + (m.wait ? 'due in ' + m.wait + 'd' : 'due now');
    box.appendChild(el('div', Tree.moveText([m.san], m.ply) + ' · ' + state, 'muted'));
  }
  return box;
}

function renderList() {
  const box = $('list'), mine = mineLines().map(x => ({ m: x.l.m, i: x.i }));
  box.textContent = '';
  $('treeNote').textContent = mine.length
    ? mine.length + (mine.length === 1 ? ' line' : ' lines') + ' where you play ' + (color === 'w' ? 'White' : 'Black') + '. Tap a ⋯ line to drill, edit or delete it.'
    : 'No lines yet for this colour.';
  const draw = b => {
    const fork = b.kids.length > 0;
    const node = el(fork ? 'details' : 'div', undefined, 'branch'), head = el(fork ? 'summary' : 'details');
    const title = fork ? head : el('summary');
    if (b.names.length) title.appendChild(el('strong', b.names.join(' › ')));
    title.appendChild(el('span', Tree.moveText(b.moves, b.ply)));
    if (fork) {
      node.open = true;
      title.appendChild(el('span', b.count + ' lines', 'muted count'));
      node.appendChild(head);
      if (b.line !== undefined) node.appendChild(lineActions(b.line));
    } else {
      title.appendChild(el('span', '\u00a0⋯', 'muted'));
      title.appendChild(el('div', summary(statusOf(b.line)) + missNote(b.line), 'muted'));
      head.append(title, lineActions(b.line));
      node.appendChild(head);
    }
    b.kids.forEach(k => node.appendChild(draw(k)));
    return node;
  };
  Tree.build(mine, color).forEach(b => box.appendChild(draw(b)));
  $('exportBtn').hidden = !mine.length;
}

// ---------- add and edit ----------
function loadEditor(moves, index) {
  editor = { game: new Chess(), index };
  moves.forEach(m => editor.game.move(m));
  selected = null; note('');
  $('movesText').value = numbered(moves);
}
function note(text) { $('note').textContent = text; $('replaceBtn').hidden = true; }

function editorMove(from, to) {
  clearGenerated();
  editor.game.move({ from, to, promotion: 'q' });
  $('movesText').value = numbered(editor.game.history());
  note(''); render();
}

function saveEditor(replace) {
  const line = { c: color, m: editor.game.history().join(' ') };
  if (!cardsFor(line).length) return note('Add at least one of your own moves first.');
  const others = lines().filter((_, j) => j !== editor.index);
  const clash = conflicts(others, line);
  if (clash.length && !replace) {
    const c = clash[0];
    note('You already play ' + c.old + ' on move ' + (Math.floor(c.ply / 2) + 1) + ' in this position; this line plays ' + c.now + '.');
    $('replaceBtn').hidden = false;
    return;
  }
  const next = addLine(others, line, replace);
  if (replace) resetChanged(lines(), next);
  Store.save('repertoire', next);
  drill = null;
  clearGenerated(); loadEditor([], null); note('Saved.'); render();
}

function importPgn(text) {
  let next = lines(), added = 0;
  const skipped = [];
  for (const g of parseGames(text)) {
    const line = { c: color, m: g.moves.join(' ') };
    if (g.error) skipped.push(g.error);
    else if (conflicts(next, line).length) {
      const c = conflicts(next, line)[0];
      skipped.push('Clash: ' + numbered(g.moves.slice(0, c.ply + 1)) + ' (you already play ' + c.old + ')');
    } else { next = addLine(next, line, false); added++; }
  }
  Store.save('repertoire', next);
  editor.index = null;
  drill = null;
  $('importNote').textContent = 'Read ' + added + ' lines into ' + (color === 'w' ? 'White' : 'Black') + '.' +
    (skipped.length ? '\nSkipped:\n' + skipped.join('\n') : '');
  render();
}

// ---------- generate lines ----------
// Stop on the move you want to play; this finds their replies and plays each one out.
let generating = null; // the run in progress
const builderEngine = createEngine();
const search = (fen, howMany, ms) => new Promise((resolve, reject) =>
  builderEngine.analyse(fen, r => r.done && resolve(r.lines), m => reject(new Error(m)), ms, howMany));

const genNote = text => { $('genNote').textContent = text; };
const listKey = list => Core.hash(list.map(l => l.c + l.m).join('|'));

// One search at a time. ui: { note(text), idle(), done(result) } for whoever asked.
function stopBuild() {
  if (!generating) return;
  const { ui } = generating;
  generating = null;
  builderEngine.stop();
  ui.idle();
}

async function runBuild(moves, ui) {
  stopBuild();
  const run = generating = { ui };
  try {
    const result = await Builder.build({
      moves, lines: lines(), rating: Number($('genElo').value), search, maia: Maia.top,
      progress: text => { if (generating === run) ui.note(text + ' This takes about a minute.'); },
      cancelled: () => generating !== run
    });
    if (generating !== run) return;
    generating = null;
    ui.idle();
    ui.done(result);
  } catch (e) {
    if (generating !== run) return; // cancelled
    generating = null;
    ui.idle();
    ui.note(e.message || 'Could not generate lines.');
  }
}

const addUi = {
  note: genNote,
  idle: () => { $('genBtn').textContent = 'Generate lines'; },
  done: r => showGenerated(r, { box: $('genResults'), note: genNote, played: editor.game.history().length,
    saved: () => { genNote('Saved. See them on the Lines tab.'); drill = null; render(); } })
};

function clearGenerated() {
  if (generating?.ui === addUi) stopBuild();
  $('genResults').textContent = '';
  genNote('');
}

function generate() {
  if (generating?.ui === addUi) return clearGenerated(); // the button reads Cancel
  const typed = parseMoves($('movesText').value); // what you see in the box is what gets used
  if (typed.error) return genNote(typed.error);
  if (!typed.moves.length) return genNote('Play up to the move you want first.');
  const moves = typed.moves;
  clearGenerated();
  color = moves.length % 2 ? 'w' : 'b'; // whoever moved last is you
  // Only the last move may differ from what you have saved, or earlier lines would be lost.
  const early = conflicts(lines(), { c: color, m: moves.slice(0, -1).join(' ') })[0];
  loadEditor(moves, null); render();
  if (early) {
    return genNote('Move ' + (Math.floor(early.ply / 2) + 1) + ' here is ' + early.now + ', but you have ' + early.old +
      ' saved in that position. To switch, Undo back to right after ' + early.now + ' and generate there.');
  }
  runBuild(moves, addUi);
  $('genBtn').textContent = 'Cancel';
}

// ---------- switch a move while drilling ----------
let swap = null; // { moves: up to your turn, old: your saved move there, choice: the new one }
const switchNote = text => { $('switchNote').textContent = text; };
const swapUi = {
  note: switchNote,
  idle: () => {},
  done: r => showGenerated(r, { box: $('switchResults'), note: switchNote, played: swap.moves.length + 1, saved: drillSaved })
};

// The position on screen, if it is your turn there and the line has a move for you.
function spot() {
  if (!drill?.line || sandbox) return null;
  const now = shown(), line = view?.previous ? drill.prev : drill.moves;
  const old = line[now.moves.length];
  return now.game.turn() === color && old ? { moves: now.moves.slice(), old } : null;
}

// The wrong move you just tried here, if there is one.
const triedHere = at => drill.tried?.at === at.moves.join(' ') && drill.tried.san !== at.old ? drill.tried.san : null;

function renderSwitchButton() {
  $('switchBtn').hidden = !drill?.line || !!sandbox;
  if ($('switchBtn').hidden) return;
  const at = spot();
  $('switchBtn').disabled = !at || !!explain?.editing;
  const tried = at && triedHere(at);
  $('switchBtn').textContent = tried ? 'Use ' + tried + ' instead' : 'Switch move';
}

function startSwitch() {
  const at = spot();
  if (!at) return;
  const tried = triedHere(at);
  if (!view) drill.peeked = true; // the comparison may show the answer
  holdLine();
  swap = { ...at, choice: null };
  selected = null; advice = null;
  closeExplain();
  Engine.stop(); analysis = null; // leave the phone's power to the search
  $('switchResults').textContent = '';
  switchNote('');
  if (tried) chooseSwitch(tried); else render();
}

function chooseSwitch(san) {
  if (san === swap.old) { switchNote(san + ' is the move you already have. Play a different one.'); return render(); }
  swap.choice = san;
  switchNote('Checking your move…');
  render();
  runBuild([...swap.moves, san], swapUi);
}

function swapMove(from, to) {
  const game = new Chess();
  swap.moves.forEach(m => game.move(m));
  const move = game.move({ from, to, promotion: 'q' });
  if (move) chooseSwitch(move.san);
}

function clearSwap() {
  if (!swap) return;
  if (generating?.ui === swapUi) stopBuild();
  swap = null;
  $('switch').hidden = true;
  $('switchResults').textContent = '';
  switchNote('');
  document.body.classList.remove('swapping');
}

function renderSwap() {
  const moves = swap.choice ? [...swap.moves, swap.choice] : swap.moves, game = new Chess();
  moves.forEach(m => game.move(m));
  const last = game.history({ verbose: true }).pop();
  drawBoard($('board'), game, swapMove, null, !!swap.choice, last ? [last.from, last.to] : []);
  $('message').textContent = swap.choice ? swap.choice + ' instead of ' + swap.old : 'Play your move instead of ' + swap.old + '.';
  $('history').textContent = numbered(moves);
  $('drillStop').textContent = 'Cancel';
}

// Carry on the session with the new lines first. Lines that were cut back leave the queue.
function drillSaved(added) {
  const now = lines(), find = m => now.find(l => l.c === color && l.m === m);
  const fresh = added.map(moves => find(moves.join(' '))).filter(Boolean);
  const rest = drill.queue.map(l => find(l.m)).filter(l => l && !fresh.includes(l));
  clearSwap();
  drill.queue = fresh.concat(rest);
  drill.retry = new Set();
  drill.total = drill.done + drill.queue.length - (drill.repeats || 0);
  drill.hold = false;
  nextLine();
  if (drill.line) { drill.message = 'Saved. Now your new lines: your move'; render(); }
}

function showGenerated(r, { box, note, played, saved }) {
  const moveNo = m => Tree.moveText([m], played - 1);
  box.textContent = '';
  note('You play ' + (r.color === 'w' ? 'White' : 'Black') + '.');
  const same = r.chosen === r.bestSan;
  box.appendChild(el('p', same ? moveNo(r.chosen) + ' is Stockfish\'s top move (' + Builder.score(r.edge) + ' for you).'
    : moveNo(r.chosen) + ' scores ' + Builder.score(r.edge) + ' for you. Stockfish prefers ' + r.bestSan + ' (' + Builder.score(r.bestEdge) + ').'
      + (r.cost >= 100 ? ' This changes a forced mate.' : ' You give up ' + r.cost.toFixed(1) + '.')));
  if (r.bad) box.appendChild(el('strong', 'That is a real cost. Check the lines below before saving.'));
  if (r.noMaia) box.appendChild(el('p', 'Maia could not load (' + (Maia.why() || 'no reason given') + '), so these are Stockfish\'s replies only.'));
  const ticks = r.candidates.map(c => {
    const row = el('label', undefined, 'cand'), tick = el('input'), text = el('div');
    tick.type = 'checkbox'; tick.checked = true;
    const from = [c.share !== null && 'Maia ' + Math.max(1, Math.round(c.share * 100)) + '%', c.rank && 'Stockfish #' + c.rank,
      c.edge !== null && 'you ' + Builder.score(c.edge)].filter(Boolean).join(' · ');
    text.append(el('span', c.san ? Tree.moveText([c.san], played) : moveNo(r.chosen)),
      el('span', from, 'muted'), el('span', numbered(c.moves), 'muted'));
    row.append(tick, text); box.appendChild(row);
    return tick;
  });
  const picked = () => r.candidates.filter((_, i) => ticks[i].checked).map(c => c.moves);
  const cut = el('p', '', 'muted'), save = el('button', '');
  const update = () => {
    const chosen = picked(), lost = Builder.replaced(lines(), r.color, chosen);
    save.textContent = 'Save ' + chosen.length + (chosen.length === 1 ? ' line' : ' lines');
    save.disabled = !chosen.length;
    cut.textContent = lost.length ? 'This cuts back ' + lost.length + (lost.length === 1 ? ' saved line that plays ' : ' saved lines that play ') +
      [...new Set(lost.map(c => c.old))].join(' or ') + ' instead. You can undo it.' : 'No saved lines are replaced.';
  };
  ticks.forEach(t => { t.onchange = update; });
  save.onclick = () => {
    const added = picked(), before = lines(), next = Builder.apply(before, r.color, added);
    Store.save('undo', { before, after: listKey(next), progress: resetChanged(before, next) }).catch(() => {});
    Store.save('repertoire', next).catch(() => {});
    box.textContent = '';
    saved(added);
  };
  update();
  box.append(cut, save);
}

// Forget the intervals of moves you have just switched. Returns what was forgotten.
function resetChanged(before, after) {
  const progress = { ...Store.get().progress }, old = {};
  for (const id of changedCards(before, after)) if (progress[id]) { old[id] = progress[id]; delete progress[id]; }
  if (Object.keys(old).length) Store.save('progress', progress).catch(() => {});
  return old;
}

// Undo stays available for as long as the lines are exactly as the last save left them.
function renderUndo() {
  const u = Store.get().undo;
  $('undoBuild').hidden = !(u?.before && u.after === listKey(lines()));
}

// ---------- Google Drive backup ----------
const driveNote = text => { $('driveNote').textContent = text; };
function driveError(e) {
  const code = e?.code || '';
  if (code === 'server_not_connected') return 'Google Drive is not available here. Check that it is connected in your Claude settings.';
  if (code === 'needs_reauth') return 'Google Drive needs you to sign in again in your Claude settings.';
  if (code === 'approval_required') return 'Drive access was not allowed. Tap again to be asked.';
  return 'Drive did not work: ' + (e?.message || code || 'unknown error');
}
// claude.ai uses your Drive connector. The web app signs in to Google itself.
const cloud = !window.claude && window.DriveWeb || Backup;
async function withDrive(button, action, job) {
  button.disabled = true; driveNote('Working…');
  try {
    const ready = await cloud.connect(action);
    if (ready === true) await job();
    else driveNote(ready || 'Google Drive backup only works in the claude.ai and web versions of this app.');
  } catch (e) { driveNote(driveError(e)); }
  button.disabled = false;
}

const explanationCount = b => '\nIncluded ' + Object.keys(b.notes).length + ' saved explanations.';
$('backupBtn').onclick = () => withDrive($('backupBtn'), 'backup', async () => {
  if (!lines().length) return driveNote('Nothing to back up yet.');
  const saved = await Store.snapshot();
  const r = await cloud.save(saved);
  $('backups').textContent = ''; // an old restore list may name a removed file
  driveNote('Saved to Drive: ' + r.title + explanationCount(saved) +
    (r.removed ? '\nMoved ' + r.removed + ' older to Drive trash.' : '') +
    (r.cleanupFailed ? '\nSome older backups could not be removed from this version.' : ''));
});

// "Dec 25, 2:03 PM · 3 hours ago". Drive says when the file was made; the file name is the fallback.
function backupLabel(file, now) {
  const name = file.title.replace('chess-drill-backup ', '').replace('.json', '');
  const made = new Date(file.createdTime || name.replace(' ', 'T'));
  if (isNaN(made)) return name;
  const when = made.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    ...(made.getFullYear() !== new Date(now).getFullYear() && { year: 'numeric' }) });
  return when + ' · ' + Core.ago(made, now);
}
$('restoreBtn').onclick = () => withDrive($('restoreBtn'), 'restore', async () => {
  const box = $('backups');
  box.textContent = '';
  const files = await cloud.list();
  driveNote(files.length ? 'Pick a backup. It replaces your lines, spots and intervals.' : 'No backups found in Drive.');
  for (const file of files) {
    const b = el('button', backupLabel(file, Date.now()), 'backup');
    b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Tap again to restore ' + b.textContent; return; }
      withDrive(b, 'restore', async () => {
        const backup = await cloud.read(file.id);
        const notes = await Store.restore(backup);
        drill = null; loadEditor([], null); box.textContent = '';
        driveNote('Restored ' + backup.repertoire.length + ' lines and ' + Object.keys(backup.progress).length + ' intervals' + (notes ? ', plus ' + notes + ' explanations.' : '.'));
        render();
      });
    };
    box.appendChild(b);
  }
});

// ---------- frame ----------
function show(name) { tab = name; selected = null; render(); }

function render() {
  if (!ready) return;
  for (const t of ['drill', 'lines', 'add', 'spots']) {
    $(t).hidden = t !== tab;
    $('tab-' + t).setAttribute('aria-pressed', t === tab);
  }
  $('cw').setAttribute('aria-pressed', color === 'w');
  $('cb').setAttribute('aria-pressed', color === 'b');
  $('empty').hidden = lines().length > 0 || tab === 'spots';
  $('colors').hidden = tab === 'spots'; // each spot has its own side
  const focus = (tab === 'drill' && !!drill?.line) || (tab === 'spots' && Spots.open()); // while drilling, the board takes over the screen
  if (focus && !document.body.classList.contains('focus')) scrollTo(0, 0);
  document.body.classList.toggle('focus', focus);
  document.body.classList.toggle('treeview', tab === 'lines'); // keeps White/Black in reach on a long tree
  $('drive').hidden = focus;
  if (tab === 'drill') renderDrill();
  if (tab === 'lines') renderList();
  if (tab === 'spots') Spots.render();
  if (tab === 'add') { drawBoard($('editBoard'), editor.game, editorMove); renderUndo(); }
}

function setColor(c) {
  clearSwap();
  color = c; drill = sandbox = null; selected = null;
  loadEditor([], null); clearGenerated();
  $('exportText').hidden = true; $('importNote').textContent = '';
  render();
}

$('cw').onclick = () => setColor('w');
$('cb').onclick = () => setColor('b');
for (const t of ['drill', 'lines', 'add', 'spots']) $('tab-' + t).onclick = () => show(t);
$('dueBtn').onclick = () => startSession(false);
$('allBtn').onclick = () => startSession(true);
$('randomBtn').onclick = () => startPractice('random', shuffled(drillLines().map(x => x.l)));
$('openingSel').onchange = () => { picked[color] = $('openingSel').value; branchPick[color] = ''; render(); };
$('weakBtn').onclick = () => startPractice('weak', weakest());
$('drillStop').onclick = () => {
  if (swap) { clearSwap(); return render(); }
  if (sandbox) return exitSandbox();
  if (drill?.mode === 'single') tab = 'lines'; // back to where you picked the line
  drill = null; render();
};
$('sandboxBtn').onclick = toggleSandbox;
$('switchBtn').onclick = startSwitch;
$('resetBtn').onclick = startOver;
document.querySelectorAll('[data-reply]').forEach(b => { b.onclick = () => playOut(b.dataset.reply); });
$('engineBtn').onclick = askEngine;
$('barBtn').onclick = toggleBar;
$('backBtn').onclick = stepBack;
$('forwardBtn').onclick = stepForward;
$('explainBtn').onclick = askExplain;
$('editBtn').onclick = editExplanation;
$('saveNoteBtn').onclick = saveEdit;
$('cancelNoteBtn').onclick = cancelEdit;
$('nextBtn').onclick = () => {
  if (!drill || !drill.hold) return;
  if (drill.mode === 'single' && !drill.queue.length) return startPractice('single', [drill.line]);
  nextLine();
};
$('undoBtn').onclick = () => { clearGenerated(); editor.game.undo(); selected = null; $('movesText').value = numbered(editor.game.history()); note(''); render(); };
$('newBtn').onclick = () => { clearGenerated(); loadEditor([], null); render(); };
$('genBtn').onclick = generate;
$('undoBuild').onclick = () => {
  const u = Store.get().undo;
  Store.save('repertoire', u.before).catch(() => {});
  Store.save('progress', { ...Store.get().progress, ...u.progress }).catch(() => {});
  Store.save('undo', {}).catch(() => {});
  clearSwap(); drill = null; clearGenerated(); genNote('Undone.'); render();
};
$('loadBtn').onclick = () => {
  clearGenerated();
  const p = parseMoves($('movesText').value);
  loadEditor(p.moves, editor.index);
  if (p.error) note(p.error);
  render();
};
$('saveBtn').onclick = () => {
  const typed = parseMoves($('movesText').value); // what you see in the box is what gets saved
  if (typed.error) return note(typed.error);
  loadEditor(typed.moves, editor.index);
  saveEditor(false); render();
};
$('replaceBtn').onclick = () => saveEditor(true);
$('importBtn').onclick = () => importPgn($('pgnText').value);
$('pgnFile').onchange = async e => { if (e.target.files[0]) importPgn(await e.target.files[0].text()); e.target.value = ''; };
$('seedBtn').onclick = () => {
  Store.save('repertoire', window.SEED.reduce((all, l) => addLine(all, l, false), lines()));
  render();
};
$('exportBtn').onclick = async () => {
  const pgn = mineLines().map(x => '[Event "Repertoire"]\n\n' + numbered(x.l.m.split(' ')) + ' *\n').join('\n');
  $('exportText').value = pgn; $('exportText').hidden = false;
  try { await navigator.clipboard.writeText(pgn); $('exportBtn').textContent = 'Copied'; }
  catch (e) { $('exportText').select(); }
};

// ---------- backup files ----------
// Outside claude.ai you can also keep backups as files, which works with no connection.
// The format is the same as the Drive backup, so either version can restore the other's.
function fileBackups() {
  $('driveHelp').textContent = 'A backup holds your lines, spots, intervals and explanations. Restoring replaces what is on this device.';
  $('fileRow').hidden = false;
  $('saveFileBtn').onclick = async () => {
    if (!lines().length) return driveNote('Nothing to back up yet.');
    try {
      const saved = await Store.snapshot();
      const name = 'chess-drill-backup ' + new Date(saved.at).toLocaleString('sv').replace(/:/g, '-') + '.json';
      const file = new File([JSON.stringify(saved)], name, { type: 'application/json' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }); // phone: Save to Files
      else {
        const link = el('a'); link.href = URL.createObjectURL(file); link.download = name; link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      }
      driveNote('Backup made: ' + lines().length + ' lines.' + explanationCount(saved));
    } catch (e) { if (e.name !== 'AbortError') driveNote('Could not make the backup: ' + e.message); }
  };
  $('loadFileBtn').onclick = () => $('restoreFile').click();
  $('restoreFile').onchange = async e => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    try {
      const backup = Backup.check(await file.text());
      if (lines().length && !confirm('Replace your lines, spots and intervals on this device with ' + file.name + '?')) return;
      const notes = await Store.restore(backup);
      clearSwap(); drill = null; loadEditor([], null);
      driveNote('Restored ' + backup.repertoire.length + ' lines and ' + Object.keys(backup.progress).length + ' intervals' + (notes ? ', plus ' + notes + ' explanations.' : '.'));
      render();
    } catch (error) { driveNote('Could not restore: ' + error.message); }
  };
}
function webDrive() {
  const box = () => {
    const set = !!DriveWeb.clientId();
    $('clientBox').hidden = set; $('clientChange').hidden = !set;
  };
  $('clientSave').onclick = () => {
    if (!DriveWeb.setClientId($('clientId').value)) return driveNote('That is not a client ID. It ends in .apps.googleusercontent.com');
    box(); driveNote(DriveWeb.clientId() ? 'Saved. Now tap Back up or Restore.' : '');
  };
  $('clientChange').onclick = () => { $('clientId').value = DriveWeb.clientId(); $('clientBox').hidden = false; $('clientChange').hidden = true; };
  box();
}
// Coming back from Google: finish what you tapped.
function finishSignIn() {
  const back = window.DriveWeb?.takeReturn();
  if (!back) return;
  drill = null; clearSwap(); render();
  if (back.error) driveNote(back.error);
  else $(back.action === 'restore' ? 'restoreBtn' : 'backupBtn').click();
  $('drive').scrollIntoView();
}
if (!window.claude) {
  fileBackups();
  if (window.DriveWeb) webDrive();
  else $('backupBtn').parentElement.hidden = true;
  addEventListener('hashchange', finishSignIn);
}
$('seedBtn').hidden = !window.SEED.length;

Store.init(() => { const first = !ready; ready = true; $('app').hidden = false; render(); if (first && !window.claude) finishSignIn(); }, s => {
  $('status').textContent = s;
  $('status').classList.toggle('ok', /^(Synced|Saved )/.test(s)); // only problems show while drilling
});
