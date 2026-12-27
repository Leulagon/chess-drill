# Chess Drill

A small opening trainer: drill your repertoire with spaced repetition and edit it freely.

## Layout
- `site/` the app. `index.html` is the screen, `core.js` the logic, `store.js` saving, `app.js` taps.
- `repertoire/white`, `repertoire/black` your PGN files.
- `tools/make_seed.js` turns those PGNs into the starter lines (`site/seed.js`).
- `tests/` checks for the logic.

## Run it on a computer
Open `site/index.html` in a browser. No server or install needed.
Saved data there stays in that browser. The hosted claude.ai copy syncs across your devices.

## Develop
    npm install
    node tools/make_seed.js
    npm test

## How it decides what to ask
Each position where you move is one card, scheduled by FSRS (`ts-fsrs`, copied to `site/fsrs.js`).
A clean first try counts as Good, a miss as Again, and a missed line repeats in the same session.
The target is 90% recall with a 90 day cap. Every graded answer is logged by month.

## Backups
`site/backup.js` saves lines, intervals and the review log as a new JSON file in the Drive folder
"Chess Drill backups". The newest five are kept; older ones are moved to Drive's trash. This describes the claude.ai version; the web version is covered below.

## Pieces
`site/pieces.js` is built by `tools/make_pieces.py` from the cm-chessboard sprite (CC BY-SA 3.0,
Cburnett and Rfc1394).

## Stockfish
`site/sf.js` and `site/sf.wasm` are the single-threaded lite build of Stockfish.js 19 (GPLv3, see
`site/stockfish-license.txt`), from the `stockfish` npm package, renamed. `site/engine.js` talks to it.
It needs the page to be served over http, so it does not work when `index.html` is opened as a file.
A move made after asking for moves is not graded as correct (a wrong one still counts as a miss).
The eval bar shows no moves, so it does not affect grading; its on/off choice is remembered in the browser.

## Explanations
Explain sends the move to Claude (the `sample` capability, on the viewer's own usage) together with
facts computed in `site/explain.js` and short Stockfish lines. The web version needs your own API key (see below).
Back and Forward step through the current line and into the one just finished.
**Lines** shows your lines as a tree with opening names (list in `site/tree.js`). Each line shows its
intervals; tap it to drill, edit or delete it. Drilling a line from here is extra reps: right answers
change nothing, a miss counts the same as in a normal review.

**Random** plays random lines until you stop. **Weak lines** plays up to 10 lines, worst first: those you
missed in their last 5 runs (a line with no runs yet counts if you missed one of its moves last time).
Both follow the extra-reps rule above.

**Generate lines** (Add tab): stop right after the move you want to play. It takes the top five replies
from Maia and from Stockfish, plays each out for four more of your moves, and shows the cost of your
move. Untick any you do not want, then save. Lines stop at move 8, since these are opening lines (`OPENING_PLIES` in `site/core.js`). This also applies to imported and hand-saved lines. Saved lines that are longer are cut on the next open, after a full copy is kept under `backup-before-move8`.
Saved lines that play something else there are cut back,
and the save can be undone. The logic is in `site/build.js`.

**Web version and Google Drive:** `offline/drive.js` (added only to `dist-offline/`) signs in to Google with a
redirect and reads and writes the same backup files as the claude.ai version. It uses the OAuth client ID built into
`drive.js` (type Web application; another can be pasted into the app), with the site's origin and full address registered on it. Scopes:
`drive.file` (its own files) and `drive.readonly` (to see claude.ai backups). Each version can only remove
backups it made. Sync is manual: Back up and Restore.

**Web explanations:** `offline/claude-api.js` (added only to `dist-offline/`) calls the Claude API with your own
key, pasted into the app and kept on the device. The claude.ai version uses claude.ai's connection instead.

**Offline version:** `python3 -I tools/offline.py` builds `dist-offline/`, which can be hosted on any HTTPS
static host and added to a phone home screen. It adds file backup, its own Google Drive sign-in and
Claude explanations with your own key. Its data is separate from the claude.ai version.

**Spots** (Spots tab): single positions to get right, added by hand. Paste a game, tap the move where you
went wrong and play what you should have played (or set a position up by playing moves). Each spot has its own
interval. When the saved line ends in mate, any move that still
forces mate in as few moves or fewer counts, checked by Stockfish. A clean first try moves on after a second; after a miss
it waits for you. **Sandbox** works on a spot too. Backups include spots. The code is in `site/spots.js`.

**Opening name** (Drill tab, while drilling an opening): folded away until tapped. Detailed names come from
Lichess's [chess-openings](https://github.com/lichess-org/chess-openings) list (CC0), matched by position and
stored in `site/openings.js`. To refresh it: `node tools/openings.js <folder holding a.tsv to e.tsv>`.

**Switch move** (Drill tab): at your turn, tap it and play the move you would rather make (or, after a miss,
tap **Use ... instead**). It generates the same lines, and saving carries on the session with them.

**Sandbox** lets you move both sides from the position on screen. Under an explanation or in the
sandbox, four buttons play 8 half-moves against Stockfish or Maia 1100, 1800 or 2300 (Maia-3, see
`site/maia/NOTICE.txt`). Your side follows your saved lines, then Stockfish. Played lines are not saved. Nothing in the
sandbox is graded, and the move you were on stops counting once you have opened it.

Each finished explanation is saved (by colour, position and move), one document each under
`notes/all/`, and shown again without asking Claude. It can be edited; saving it empty deletes it. Drive backups include them,
and restoring merges them, keeping the newer copy of each.

## Ideas for next steps
Save your own notes per move, import straight from Chess.com.
