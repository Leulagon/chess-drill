# Chess Drill

A spaced-repetition chess opening trainer that runs in the browser and works offline.
Repertoire and progress are stored on the device; none of it is in this repository. Backing up to your own Google Drive is optional. So are Claude explanations, with your own API key.

## Third-party components

- Stockfish.js 19 (`sf.js`, `sf.wasm`): GPL-3.0, see `stockfish-license.txt`. Source: https://github.com/nmrugg/stockfish.js
- Maia-3 model (`maia/maia3.onnx`): AGPL-3.0. Source, conversion and checksum: `maia/NOTICE.txt`
- onnxruntime-web (`maia/ort*`): MIT, https://github.com/microsoft/onnxruntime
- chess.js: BSD-2-Clause, see `licenses-chess.js.txt`
- ts-fsrs (`fsrs.js`): MIT, see `licenses-ts-fsrs.txt`
- Chess pieces (`pieces.js`): Cburnett and Rfc1394, modified by shaack, CC BY-SA 3.0

Source, tests and build script: `src/` (start with `src/CLAUDE.md`).
