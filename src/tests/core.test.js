// Run: npm test
const test = require('node:test'), assert = require('node:assert');
const C = require('../site/core.js');
const line = (c, text) => ({ c, m: C.parseMoves(text).moves.join(' ') });

test('reads a pasted game with marks and results', () => {
  assert.deepStrictEqual(C.parseMoves('1. e4 d6 2. Nf3 $6 {note} Nf6 (2... e5) 3. d4?! 1-0').moves, ['e4', 'd6', 'Nf3', 'Nf6', 'd4']);
  assert.strictEqual(C.parseGames('[Event "a"]\n\n1. e4 e5 *\n\n[Event "b"]\n\n1. d4 *').length, 2);
});

test('finds two different moves in one position, then replaces', () => {
  const old = [line('b', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 b5')];
  const now = line('b', '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 6. Re1 d6');
  assert.strictEqual(C.conflicts(old, now)[0].old, 'b5');
  assert.deepStrictEqual(C.addLine(old, now, true), [now]);
});

test('matches transpositions after a double pawn push', () => {
  const a = line('w', '1. d4 Nf6 2. c4 e6 3. Nc3'), b = line('w', '1. c4 e6 2. d4 Nf6 3. Nf3');
  assert.strictEqual(C.conflicts([a], b).length, 1);
});

test('FSRS intervals grow, cap at 90 days and shrink after a miss', () => {
  let now = new Date(2026, 11, 23, 20).getTime();
  const p = {}, gaps = [];
  for (let i = 0; i < 5; i++) { p.x = C.grade(p, 'x', true, now); gaps.push(p.x.days); now = p.x.due; }
  assert.deepStrictEqual(gaps, [3, 14, 57, 90, 90]);
  const missed = C.grade(p, 'x', false, now);
  assert.ok(missed.days < 90 && missed.days >= 1);
});

test('one change per day: early answers and repeat misses are ignored', () => {
  const now = Date.now(), p = { x: C.grade({}, 'x', false, now) };
  assert.strictEqual(p.x.days, 1);
  assert.strictEqual(C.isDue(p, 'x', now), false);
  assert.strictEqual(C.grade(p, 'x', true, now), p.x);
  assert.strictEqual(C.grade(p, 'x', false, now), p.x);
});

test('progress from the old levels keeps its due date and history', () => {
  const now = new Date(2026, 11, 23, 12).getTime(), due = new Date(2026, 11, 30).getTime();
  const p = { x: { box: 3, due } };
  assert.strictEqual(C.isDue(p, 'x', now), false);
  assert.ok(C.grade(p, 'x', true, due).days > 7);
});

test('reads a Drive download and rejects files that are not backups', () => {
  const B = require('../site/backup.js');
  const good = JSON.stringify({ app: 'chess-drill', repertoire: [{ c: 'w', m: 'e4' }], progress: {}, logs: {} });
  const blob = Buffer.from(good).toString('base64');
  assert.strictEqual(B.fileText({ content: [{ type: 'resource', resource: { blob } }] }), good);
  assert.strictEqual(B.fileText({ content: [], payload: { content: blob } }), good);
  assert.strictEqual(B.check(good).repertoire.length, 1);
  assert.throws(() => B.check('{"app":"chess-drill","repertoire":[]}'));
});

test('a sixth backup trashes only the oldest', async () => {
  const files = [{ id: 'dir', folder: true }], trashed = [];
  let n = 0;
  globalThis.claude = { use: async () => ({ callTool: async (server, tool, a) => {
    if (tool === 'trash_file') { trashed.push(a.fileId); files.splice(files.findIndex(f => f.id === a.fileId), 1); return {}; }
    if (tool === 'create_file') {
      const f = { id: 'f' + ++n, createdTime: '2026-12-' + String(10 + n) };
      files.push(f); return { payload: f };
    }
    return { payload: { files: files.filter(f => !!f.folder === a.query.startsWith('title =')) } };
  } }) };
  const B = require('../site/backup.js');
  await B.connect();
  for (let i = 0; i < 5; i++) await B.save({ at: Date.now() });
  assert.deepStrictEqual(trashed, []);
  const sixth = await B.save({ at: Date.now() });
  assert.deepStrictEqual([sixth.removed, sixth.cleanupFailed, trashed], [1, false, ['f1']]);
  assert.strictEqual((await B.list()).length, 5);
  delete globalThis.claude;
});

test('explain: facts about a move come from the board', () => {
  const { Chess } = require('../site/chess.js');
  const Explain = require('../site/explain.js');
  const game = new Chess();
  ['e4', 'e5', 'Nf3', 'Nc6'].forEach(m => game.move(m));
  const facts = Explain.facts(Chess, game.fen(), 'Bc4').join('\n');
  assert.match(facts, /pawn on f7 \(defended by king on e8\)/);
  assert.match(facts, /bishop went from f1 to c4/);
  assert.match(facts, /opens a line for the rook on h1/);
});

test('tree: branches, names and transpositions', () => {
  const Tree = require('../site/tree.js');
  const lines = ['e4 e5 Nf3 f6 Nxe5 fxe5', 'e4 e5 Nf3 f6 Nxe5 Qe7', 'e4 d6 d4 e5 Nf3 exd4 Nxd4'].map(m => ({ m }));
  const [e4] = Tree.build(lines, 'w');
  assert.deepStrictEqual([e4.count, e4.names], [3, []]);
  const [open, pirc] = e4.kids;
  assert.deepStrictEqual(open.names, ['Damiano Defence']);
  assert.deepStrictEqual(open.kids.map(k => Tree.moveText(k.moves, k.ply)), ['3...fxe5', '3...Qe7']);
  assert.deepStrictEqual(pirc.names, ['Pirc Defence', 'Philidor Defence (by transposition)']);
});

test('extra reps: right answers change nothing, a miss counts as in any review', () => {
  const now = new Date(2026, 11, 24, 12).getTime(), l = line('w', '1. e4 e5 2. Nf3 Nc6 3. Bc4');
  const [a, b] = C.cardsFor(l);
  const old = { due: new Date(2027, 1, 2).getTime(), last: now, days: 57, s: 57, d: 5, reps: 3, lapses: 0 };
  const progress = { [a.id]: old };
  assert.strictEqual(C.practiceGrade(progress, a.id, true, now), old);
  assert.strictEqual(C.practiceGrade(progress, b.id, true, now), undefined);
  assert.deepStrictEqual(C.practiceGrade(progress, a.id, false, now), C.grade(progress, a.id, false, now));
  const s = C.lineStatus(l, progress, now);
  assert.deepStrictEqual([s.min, s.max, s.fresh, s.due, s.moves[0].wait], [57, 57, 2, 0, 40]);
});

test('line misses: last five runs, and weak lines worst first', () => {
  const a = line('w', '1. e4 e5 2. Nf3'), b = line('w', '1. d4 d5 2. c4'), c = line('w', '1. c4 e5 2. Nc3');
  let stats = {};
  for (const missed of [1, 1, 0, 0, 0, 0]) stats = C.addRun(stats, a, missed);
  assert.deepStrictEqual(C.recentRuns(stats, a), { runs: 5, missed: 1 });
  stats = C.addRun(stats, b, 1);
  // c has no runs yet: one of its two moves was missed last time it was graded.
  const progress = { [C.cardsFor(c)[0].id]: { missed: true } };
  assert.deepStrictEqual(C.weakLines([a, b, c], stats, progress), [b, c, a]);
  for (let i = 0; i < 5; i++) stats = C.addRun(stats, a, 0);
  assert.deepStrictEqual(C.weakLines([a], stats, {}), []);
});

test('generate lines: Maia and Stockfish replies, then old lines at that move are replaced', async () => {
  const B = require('../site/build.js'), Chess = C.Chess;
  // A stand-in engine that just takes legal moves in order.
  const legal = fen => new Chess(fen).moves({ verbose: true }).map(m => m.from + m.to);
  const search = async (fen, n) => legal(fen).slice(0, n).map(uci => ({ type: 'cp', value: 30, pv: [uci] }));
  const maia = async fen => [{ uci: legal(fen).at(-1), share: 0.5 }, { uci: legal(fen)[0], share: 0.2 }];
  const old = [line('w', '1. e4 e5 2. d4 exd4 3. Qxd4'), line('b', '1. e4 c5')];
  const r = await B.build({ moves: ['e4', 'e5', 'Nf3'], lines: old, rating: 1100, search, maia });
  assert.strictEqual(r.color, 'w');
  assert.strictEqual(r.candidates.length, 6); // 2 from Maia plus 4 of Stockfish's 5
  assert.ok(Math.abs(r.edge + 0.3) < 1e-9 && Math.abs(r.cost - 0.6) < 1e-9);
  for (const c of r.candidates) assert.strictEqual(c.moves.length, 11); // your move, reply, four more of yours
  const chosen = r.candidates.map(c => c.moves);
  assert.deepStrictEqual(B.replaced(old, 'w', chosen).map(c => c.old), ['d4']);
  const next = B.apply(old, 'w', chosen);
  assert.strictEqual(next.filter(l => l.c === 'w').length, 6);
  assert.ok(!next.some(l => l.m.includes('d4 exd4')));
  assert.ok(next.some(l => l.c === 'b'));
});

test('a switched move is reported so its interval can restart', () => {
  const before = [line('w', '1. e4 e5 2. d4')], after = [line('w', '1. e4 e5 2. Nf3')];
  assert.deepStrictEqual(C.changedCards(before, after), [C.cardsFor(before[0])[1].id]);
  assert.deepStrictEqual(C.changedCards(before, before), []);
});

test('a tried move is acceptable within 5 points of winning chances', async () => {
  const B = require('../site/build.js');
  const judge = (top, own) => B.judge('fen', 'b1c3', async (fen, n, ms, only) =>
    [{ type: 'cp', value: only ? own : top, pv: [only || 'd2d4'] }]);
  assert.strictEqual((await judge(30, -10)).ok, true);   // 0.4 pawns from level
  assert.strictEqual((await judge(30, -40)).ok, false);  // 0.7 pawns from level
  assert.strictEqual((await judge(900, 700)).ok, true);  // 2 pawns, but still winning easily
});

test('generated opening lines stop at move 8', async () => {
  const B = require('../site/build.js'), Chess = C.Chess;
  const legal = fen => new Chess(fen).moves({ verbose: true }).map(m => m.from + m.to);
  const search = async (fen, n) => legal(fen).slice(0, n).map(uci => ({ type: 'cp', value: 30, pv: [uci] }));
  const maia = async () => null;
  // A real opening, long enough to run past move 8.
  const opening = n => C.parseMoves('e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3 Nb8 d4 Nbd7 Nbd2').moves.slice(0, n);
  const at = n => B.build({ moves: opening(n), lines: [], rating: 1100, search, maia });
  for (const n of [11, 13, 15, 16]) {
    const r = await at(n);
    for (const c of r.candidates) assert.ok(c.moves.length <= 16 && c.moves.length >= n, n + ': ' + c.moves.length);
  }
  assert.strictEqual(new Set((await at(15)).candidates.map(c => c.moves.join())).size, 5); // replies kept
  assert.strictEqual((await at(16)).candidates.length, 1); // just the line itself
  await assert.rejects(at(17), /stop at move 8/);
});

test('openings lists each named opening with its lines', () => {
  const Tree = require('../site/tree.js');
  const got = Tree.openings([{ m: 'e4 e5 Nf3 Nc6 c3 d5', i: 0 }, { m: 'e4 e5 Nc3 Nf6 f4', i: 1 }, { m: 'e4 d6 d4 g6', i: 2 }], 'b');
  const by = Object.fromEntries(got.map(o => [o.name, o.ids]));
  assert.deepStrictEqual(by['Ponziani Opening'], [0]);
  assert.ok(!by['Pirc Defence'] && !by['Modern Defence'], 'your own side\'s openings are left out');
});

test('a Modern line is not also counted as a Pirc', () => {
  const Tree = require('../site/tree.js');
  const lines = [{ m: 'e4 d6 d4 g6 Nc3', i: 0 }, { m: 'e4 d6 d4 Nf6 Nc3', i: 1 }, { m: 'e4 e5 Nf3', i: 2 }];
  const by = Object.fromEntries(Tree.openings(lines, 'w').map(o => [o.name, o.ids]));
  assert.deepStrictEqual([by['Pirc Defence'], by['Modern Defence']], [[1], [0]]);
  const d6 = Tree.build(lines, 'w')[0].kids.find(k => k.moves[0] === 'd6');
  assert.deepStrictEqual([d6.names, d6.kids.map(k => k.names)], [[], [['Modern Defence'], ['Pirc Defence']]]);
});

test('ago says how long since a backup', () => {
  const C = require('../site/core.js'), min = 60000, now = 1e12;
  assert.deepStrictEqual([0, 1, 59, 60, 1439, 1440, 4320].map(m => C.ago(now - m * min, now)),
    ['just now', '1 minute ago', '59 minutes ago', '1 hour ago', '23 hours ago', '1 day ago', '3 days ago']);
});

test('spots: their own schedule id, any mate counts, bad ones are refused', () => {
  const C = require('../site/core.js');
  const fen = new C.Chess().fen();
  const spot = { c: 'w', fen, m: ['e4'] };
  assert.notStrictEqual(C.spotId(spot), C.cardsFor({ c: 'w', m: 'e4' })[0].id);
  assert.deepStrictEqual([C.spotAccepts('Qxc7#', 'Qc5#'), C.spotAccepts('Qxc7#', 'Qc5+'), C.spotAccepts('Nb5', 'Nb5'), C.spotAccepts('Nb5', 'Qd8#')], [true, false, true, false]);
  assert.strictEqual(C.spotAccepts('Rad1+', 'Rfd1+', ['Rfd1+']), true);
  assert.deepStrictEqual([spot, { c: 'b', fen, m: ['e4'] }, { c: 'w', fen: 'x', m: ['e4'] }, { c: 'w', fen, m: ['e5'] }, null].map(C.validSpot), [true, false, false, false, false]);
});

test("1.e3 lines can be practised as the Van 't Kruijs", () => {
  const Tree = require('../site/tree.js');
  const lines = [{ m: 'e3 e5 d4 exd4', i: 0 }, { m: 'e4 e5 Nf3 Nc6', i: 1 }];
  assert.deepEqual(Tree.openings(lines, 'b').find(o => o.name === "Van 't Kruijs Opening").ids, [0]);
});

test('lines longer than move 8 are cut, and ones that become the same are merged', () => {
  const stem = 'e4 d6 d4 g6 Nc3 Bg7 Be3 c6 Qd2 Nd7 Nf3 b5 a3 Ngf6';
  const white = [{ c: 'w', m: stem + ' Bh6 O-O Bxg7' }, { c: 'w', m: stem + ' Bh6 Qa5 Nh3' }];
  assert.deepStrictEqual(C.capLines(white), [{ c: 'w', m: stem + ' Bh6' }]);
  const black = [{ c: 'b', m: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3' }];
  assert.strictEqual(C.capLines(black)[0].m.split(' ').length, 16);
  const short = [{ c: 'w', m: 'e4 e5 Nf3' }];
  assert.strictEqual(C.capLines(short), short);
});

test('the opening name is the most exact one reached so far', () => {
  const Tree = require('../site/tree.js');
  const at = m => Tree.nameAt(m ? m.split(' ') : []);
  assert.strictEqual(at(''), '');
  assert.strictEqual(at('e4'), "King's Pawn Game");
  assert.strictEqual(at('e4 e5 Nf3'), "King's Knight Opening");
  assert.match(at('e4 e5 Nf3 f6 Nxe5 fxe5'), /Damiano Defense/);
  assert.match(at('e4 e5 Nf3 Nc6 c3 d5 Qa4 f6'), /^Ponziani Opening: /);
  assert.strictEqual(at('e4 e5 Nc3 Nf6 f4 d5 h3 h6'), at('e4 e5 Nc3 Nf6 f4 d5')); // past the book, the last name stays
  assert.match(at('Nf3 Nc6 e4 e5'), /King's Knight/); // another move order
  assert.ok(!Tree.openings([{ m: 'e4 e5 Nf3', i: 0 }, { m: 'e3 e5', i: 1 }], 'b').some(o => o.name === 'Open Game'));
});
