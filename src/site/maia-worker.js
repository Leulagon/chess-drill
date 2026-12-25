// Runs Maia-3 (a model of how people of a given rating move) away from the screen.
// It is sent a position and its legal moves, and answers with the five most likely.
importScripts('maia/ort.wasm.min.js');
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL('maia/', self.location.href).href;

let loading = null;
function load() {
  return loading = loading || (async () => {
    const response = await fetch('maia/maia3.onnx');
    if (!response.ok) throw new Error('model ' + response.status);
    return ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()));
  })().catch(error => { loading = null; throw error; });
}

// The model sees the board from the side to move: for Black it is flipped top to bottom
// and the colours are swapped. Squares count a1, b1 ... h8. Each square has 12 piece
// channels (your P N B R Q K, then theirs), repeated for 8 history slots.
function encode(fen) {
  const [placement, turn] = fen.split(' ');
  const tokens = new Float32Array(64 * 96);
  placement.split('/').forEach((row, fromTop) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { file += +ch; continue; }
      const white = ch === ch.toUpperCase();
      const rank = turn === 'w' ? 7 - fromTop : fromTop;
      const mine = white === (turn === 'w');
      const channel = (mine ? 0 : 6) + 'pnbrqk'.indexOf(ch.toLowerCase());
      for (let slot = 0; slot < 8; slot++) tokens[(rank * 8 + file) * 96 + slot * 12 + channel] = 1;
      file++;
    }
  });
  return tokens;
}

// Where a move sits among the model's 4352 outputs.
function index(move, black) {
  const file = s => s.charCodeAt(0) - 97;
  if (move.promotion) return 4096 + (file(move.from) * 8 + file(move.to)) * 4 + 'qrbn'.indexOf(move.promotion);
  const square = s => (black ? 8 - Number(s[1]) : Number(s[1]) - 1) * 8 + file(s);
  return square(move.from) * 64 + square(move.to);
}

async function predict({ fen, moves, rating }) {
  const session = await load();
  const elo = () => new ort.Tensor('float32', Float32Array.from([rating]), [1]);
  const out = await session.run({ tokens: new ort.Tensor('float32', encode(fen), [1, 64, 96]), self_elo: elo(), oppo_elo: elo() });
  const logits = out.move_logits.data, black = fen.split(' ')[1] === 'b';
  // Only legal moves count.
  const weights = moves.map(m => Math.exp(logits[index(m, black)]));
  const total = weights.reduce((a, b) => a + b, 0);
  const ranked = moves.map((move, i) => ({ move, share: weights[i] / total })).sort((a, b) => b.share - a.share);
  return { ranked: ranked.slice(0, 5) };
}

let queue = Promise.resolve();
onmessage = e => {
  const { id, ...request } = e.data;
  queue = queue.then(() => predict(request))
    .then(answer => postMessage({ id, ...answer }), error => postMessage({ id, error: String(error?.message || error) }));
};
