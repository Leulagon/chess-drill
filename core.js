// Pure logic: no screen or storage code here, so it can be tested in Node.
(function (root) {
  const Chess = root.Chess || require('chess.js').Chess;
  // Scheduling is FSRS, the open algorithm Anki offers (library: ts-fsrs, MIT).
  const FSRS = root.FSRS || require('ts-fsrs');
  const scheduler = FSRS.fsrs({
    request_retention: 0.9,   // review when the chance you remember it drops to 90%
    maximum_interval: 90,     // never hide an opening move for longer than this
    enable_fuzz: false,       // no random jitter
    enable_short_term: false  // whole days only; the app repeats missed lines itself
  });
  const OLD_INTERVALS = [0, 1, 3, 7, 16, 35, 90]; // used only to convert earlier progress

  // A position is the board, side to move, castling rights and en passant square.
  // chess.js lists an en passant square after every double push, so drop it unless
  // the capture is really possible. Otherwise transpositions would not match.
  function positionKey(game) {
    const f = game.fen().split(' ');
    if (f[3] !== '-' && !game.moves({ verbose: true }).some(m => m.flags.includes('e'))) f[3] = '-';
    return f.slice(0, 4).join(' ');
  }

  function hash(s) { // FNV-1a, gives a short id that is safe to use as a field name
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(16);
  }

  // Move text (with or without move numbers, comments, ?! marks) -> clean SAN list.
  function parseMoves(text) {
    let t = text.replace(/\[[^\]]*\]/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/;[^\n]*/g, ' ');
    let prev;
    do { prev = t; t = t.replace(/\([^()]*\)/g, ' '); } while (t !== prev); // side variations
    const game = new Chess(), moves = [];
    for (let tok of t.split(/\s+/)) {
      tok = tok.replace(/^\d+\.+/, '').replace(/[!?]+$/, '');
      if (!tok || /^\$\d+$/.test(tok)) continue;
      if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) break;
      const m = game.move(tok, { sloppy: true });
      if (!m) return { moves, error: 'Could not read move "' + tok + '" after ' + moves.length + ' half-moves.' };
      moves.push(m.san);
    }
    return { moves, error: null };
  }

  function parseGames(pgn) {
    return pgn.replace(/\r/g, '').split(/(?:^|\s)(?:1-0|0-1|1\/2-1\/2|\*)(?=\s|$)|\n\s*\n(?=\[)/)
      .map(parseMoves).filter(g => g.moves.length || g.error);
  }

  // Your moves in one line: [{ply, key, id, san}]. color is 'w' or 'b'.
  // Replaying a line is slow on a phone, so each line is worked out only once.
  const cache = new Map();
  function cardsFor(line) {
    const cached = cache.get(line.c + line.m);
    if (cached) return cached;
    const game = new Chess(), cards = [];
    line.m.split(' ').forEach((san, ply) => {
      if (game.turn() === line.c) {
        const key = positionKey(game);
        cards.push({ ply, key, id: hash(line.c + key), san });
      }
      game.move(san);
    });
    cache.set(line.c + line.m, cards);
    return cards;
  }

  // Cards whose answer differs between two repertoires. Their review history belongs to the
  // old move, so the new one should start fresh.
  function changedCards(before, after) {
    const answers = list => new Map(list.flatMap(cardsFor).map(c => [c.id, c.san]));
    const now = answers(after);
    return [...answers(before)].filter(([id, san]) => now.has(id) && now.get(id) !== san).map(([id]) => id);
  }

  const OPENING_PLIES = 16; // opening lines stop at move 8

  // Cut a line to the limit. A White line that was cut also loses Black's last reply,
  // which leaves nothing to practise.
  function capLine(line) {
    const moves = line.m.split(' ');
    if (moves.length <= OPENING_PLIES) return line;
    return { c: line.c, m: moves.slice(0, line.c === 'w' ? OPENING_PLIES - 1 : OPENING_PLIES).join(' ') };
  }

  // Drop lines with none of your moves, and lines already contained in a longer one.
  function tidy(list) {
    return list.filter((a, i) => a.m && cardsFor(a).length && !list.some((b, j) =>
      i !== j && a.c === b.c && (b.m + ' ').startsWith(a.m + ' ') && (b.m.length > a.m.length || j < i)));
  }

  // The saved lines cut to the limit, or the same list when none is over it.
  function capLines(lines) {
    return lines.some(l => capLine(l) !== l) ? tidy(lines.map(capLine)) : lines;
  }

  // Positions where the new line has you play something different from a saved line.
  function conflicts(lines, line) {
    line = capLine(line);
    const mine = new Map(cardsFor(line).map(c => [c.key, c]));
    const out = [];
    lines.forEach((other, index) => {
      if (other.c !== line.c) return;
      const hit = cardsFor(other).find(c => mine.has(c.key) && mine.get(c.key).san !== c.san);
      if (hit) out.push({ index, ply: hit.ply, old: hit.san, now: mine.get(hit.key).san });
    });
    return out;
  }

  // Add a line. replace=true cuts saved lines just before the move being replaced.
  function addLine(lines, line, replace) {
    let out = lines.slice();
    if (replace) {
      for (const c of conflicts(lines, line)) out[c.index] = { c: line.c, m: lines[c.index].m.split(' ').slice(0, c.ply).join(' ') };
    }
    out.push(capLine(line));
    return tidy(out);
  }

  function today(now) { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function addDays(now, n) { const d = new Date(today(now)); d.setDate(d.getDate() + n); return d.getTime(); }
  // FSRS counts days in UTC, so hand it your local calendar date at UTC noon.
  function utcNoon(ms) { const d = new Date(ms); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12)); }
  function isDue(progress, id, now) { const p = progress[id]; return !p || p.due <= today(now); }

  // Turn what we saved into the card object FSRS expects.
  function toCard(p, now) {
    let saved = p;
    if (p && !p.s && p.box > 0) { // progress from the old fixed levels
      const days = OLD_INTERVALS[p.box];
      const d = scheduler.next(FSRS.createEmptyCard(utcNoon(now)), utcNoon(now), FSRS.Rating.Good).card.difficulty;
      saved = { due: p.due, last: addDays(p.due, -days), days, s: days, d, reps: p.box, lapses: 0 };
    }
    if (!saved || !saved.s) return FSRS.createEmptyCard(utcNoon(now));
    return {
      due: utcNoon(saved.due), last_review: utcNoon(saved.last), stability: saved.s, difficulty: saved.d,
      elapsed_days: 0, scheduled_days: saved.days, learning_steps: 0,
      reps: saved.reps, lapses: saved.lapses, state: FSRS.State.Review
    };
  }

  // First try correct = "Good", miss = "Again". Returns the old record if nothing changes:
  // a correct move before it is due, or a second miss on the same day.
  function grade(progress, id, correct, now) {
    const p = progress[id];
    if (correct && !isDue(progress, id, now)) return p;
    if (!correct && p && p.missed && p.last === today(now)) return p;
    const rating = correct ? FSRS.Rating.Good : FSRS.Rating.Again;
    const card = scheduler.next(toCard(p, now), utcNoon(now), rating).card;
    return {
      due: addDays(now, card.scheduled_days), last: today(now), days: card.scheduled_days,
      s: card.stability, d: card.difficulty, reps: card.reps, lapses: card.lapses, missed: !correct
    };
  }

  // Extra reps from the Lines tab: a right answer changes nothing, a miss counts as in any review.
  function practiceGrade(progress, id, correct, now) {
    return correct ? progress[id] : grade(progress, id, false, now);
  }

  // Intervals of your moves in one line. days is null for a move you have never been graded on;
  // wait is how many days until it is due (0 = due now).
  function lineStatus(line, progress, now) {
    const moves = cardsFor(line).map(c => {
      const p = progress[c.id];
      return { ply: c.ply, san: c.san, days: p ? p.days : null,
        wait: p ? Math.max(0, Math.round((p.due - today(now)) / 86400000)) : 0 };
    });
    const seen = moves.filter(m => m.days !== null);
    return { moves, fresh: moves.length - seen.length, due: seen.filter(m => !m.wait).length,
      min: seen.length ? Math.min(...seen.map(m => m.days)) : null,
      max: seen.length ? Math.max(...seen.map(m => m.days)) : null };
  }

  // How often you miss each line. r holds the last runs, oldest first: 1 = missed something.
  const RECENT = 5;
  const lineId = line => hash(line.c + line.m);

  function addRun(stats, line, missed) {
    const id = lineId(line), r = (stats[id]?.r || []).concat(missed ? 1 : 0).slice(-RECENT);
    return { ...stats, [id]: { r } };
  }

  function recentRuns(stats, line) {
    const r = stats[lineId(line)]?.r || [];
    return { runs: r.length, missed: r.reduce((a, b) => a + b, 0) };
  }

  // Lines worth extra work, worst first. A line with recorded runs is judged by them.
  // One with none yet is judged by the share of its moves you missed at their last grading.
  function weakLines(lines, stats, progress) {
    const score = line => {
      const { runs, missed } = recentRuns(stats, line);
      if (runs) return missed / runs;
      const cards = cardsFor(line);
      return cards.filter(c => progress[c.id]?.missed).length / cards.length;
    };
    return lines.map(line => ({ line, score: score(line), missed: recentRuns(stats, line).missed }))
      .filter(x => x.score > 0)
      .sort((a, b) => b.score - a.score || b.missed - a.missed)
      .map(x => x.line);
  }

  function numbered(moves) {
    return moves.map((m, i) => (i % 2 ? '' : (i / 2 + 1) + '. ') + m).join(' ');
  }

  // "3 hours ago", for telling backups apart at a glance.
  function ago(then, now) {
    const minutes = Math.floor((now - then) / 60000);
    const [n, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [Math.floor(minutes / 60), 'hour'] : [Math.floor(minutes / 1440), 'day'];
    return n < 1 ? 'just now' : n + ' ' + unit + (n === 1 ? '' : 's') + ' ago';
  }

  // ---------- spots ----------
  // One position to solve: { c: side to move, fen, m: [your move, their reply, your move…], note }.
  // It has one schedule of its own, kept apart from the openings.
  const spotId = spot => hash('spot' + spot.c + positionKey(new Chess(spot.fen)));
  // The saved move, another first move listed as just as good, or any mate where the saved move is mate.
  const spotAccepts = (want, san, also = []) => san === want || also.includes(san) || (want.endsWith('#') && san.endsWith('#'));
  function validSpot(s) {
    if (!s || (s.c !== 'w' && s.c !== 'b') || typeof s.fen !== 'string' || !Array.isArray(s.m) || !s.m.length) return false;
    const game = new Chess();
    return game.load(s.fen) && game.turn() === s.c && s.m.every(san => typeof san === 'string' && game.move(san));
  }

  const api = { spotId, spotAccepts, validSpot, ago, Chess, positionKey, hash, parseMoves, parseGames, cardsFor, changedCards, conflicts, addLine, OPENING_PLIES, capLines, isDue, grade, practiceGrade, lineStatus, addRun, recentRuns, weakLines, numbered };
  if (typeof module !== 'undefined') module.exports = api; else root.Core = api;
})(typeof window !== 'undefined' ? window : globalThis);
