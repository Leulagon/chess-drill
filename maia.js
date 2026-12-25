// Page side of Maia. The model (about 22 MB with its runtime) is only fetched when first asked.
window.Maia = (() => {
  let worker = null, next = 0;
  const waiting = new Map();
  let lastError = '';

  function reset() {
    worker?.terminate();
    worker = null;
    for (const done of waiting.values()) done(null);
    waiting.clear();
  }

  // The likeliest moves (up to five) in this position for a player of this rating,
  // as [{ uci, share }], or null if Maia cannot run here.
  function ask(fen, moves, rating) {
    if (!worker) {
      try { worker = new Worker('maia-worker.js'); }
      catch (e) { lastError = e.message; return Promise.resolve(null); }
      worker.onmessage = e => {
        const done = waiting.get(e.data.id);
        waiting.delete(e.data.id);
        if (e.data.error) { lastError = e.data.error; console.warn('Maia: ' + e.data.error); }
        done?.(e.data.error ? null : e.data.ranked.map(({ move, share }) => ({ uci: move.from + move.to + (move.promotion || ''), share })));
      };
      worker.onerror = e => { lastError = e.message || 'it stopped, possibly out of memory'; reset(); };
    }
    return new Promise(resolve => {
      const id = ++next;
      waiting.set(id, resolve);
      worker.postMessage({ id, fen, moves, rating });
    });
  }

  async function top(fen, rating, howMany = 5) {
    const moves = new window.Chess(fen).moves({ verbose: true })
      .map(m => ({ from: m.from, to: m.to, promotion: m.promotion }));
    if (!moves.length) return null;
    let list = await ask(fen, moves, rating);
    if (!list) { reset(); list = await ask(fen, moves, rating); } // one fresh start
    return list && list.slice(0, howMany);
  }

  const best = (fen, rating) => top(fen, rating, 1).then(list => list && list[0] || null);

  return { best, top, why: () => lastError };
})();
