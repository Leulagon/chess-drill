// Talks to Stockfish, which runs in a background worker (sf.js and sf.wasm) so the
// board stays responsive. The engine is only loaded the first time you ask.
window.createEngine = () => {
  const THINK_MS = 2500, LINES = 3, START_TIMEOUT_MS = 20000;
  let worker = null, running = null, waiting = null, timer = null;

  function fail(message) {
    const asked = [running, waiting].filter(Boolean);
    clearTimeout(timer);
    worker?.terminate();
    worker = running = waiting = null;
    asked.forEach(r => { if (!r.cancelled) r.onError(message); });
  }

  function start(request) {
    running = request;
    worker.postMessage('setoption name MultiPV value ' + request.howMany);
    worker.postMessage('position fen ' + request.fen);
    worker.postMessage('go movetime ' + request.time + (request.only ? ' searchmoves ' + request.only : ''));
  }

  function onLine(text) {
    if (/^(uciok|info|bestmove)/.test(text)) clearTimeout(timer); // it started
    if (!running) return;
    if (text.startsWith('bestmove')) {
      const done = running;
      running = null;
      if (!done.cancelled) done.onUpdate({ ...done.result, done: true });
      if (waiting) { const next = waiting; waiting = null; start(next); }
      return;
    }
    if (running.cancelled || !text.startsWith('info ') || /bound/.test(text)) return;
    const m = text.match(/ depth (\d+) .*?multipv (\d+) score (cp|mate) (-?\d+).* pv (.+)$/);
    if (!m) return;
    const [, depth, rank, type, value, pv] = m;
    running.result.depth = +depth;
    running.result.lines[rank - 1] = { type, value: +value, pv: pv.split(' ') };
    running.onUpdate({ ...running.result, done: false });
  }

  function analyse(fen, onUpdate, onError, time = THINK_MS, howMany = LINES, only = null) {
    const request = { fen, time, howMany, only, onUpdate, onError, cancelled: false, result: { depth: 0, lines: [] } };
    if (!worker) {
      try { worker = new Worker('sf.js'); }
      catch (e) { return onError('Stockfish only runs in the claude.ai version of this app.'); }
      worker.onmessage = e => onLine(String(e.data));
      worker.onerror = () => fail('Stockfish could not load. Close and reopen the app, then try again.');
      worker.postMessage('uci');
      worker.postMessage('setoption name Hash value 16');
      timer = setTimeout(() => fail('Stockfish did not start. Close and reopen the app, then try again.'), START_TIMEOUT_MS);
    }
    if (running) { running.cancelled = true; waiting = request; worker.postMessage('stop'); }
    else start(request);
  }

  function stop() {
    waiting = null;
    if (running && !running.cancelled) { running.cancelled = true; worker.postMessage('stop'); }
  }

  return { analyse, stop };
};
window.Engine = createEngine();
