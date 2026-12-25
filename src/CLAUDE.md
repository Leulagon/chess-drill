# Chess Drill: notes for working on it

The repository root is the built web app that GitHub Pages serves (https://leulagon.github.io/chess-drill/).
The source is here in `src/`. Never edit the root files by hand.

## Making a change
1. Show the proposed change in chat and get a yes before pushing.
2. Edit in `src/`, then from `src/`: `npm ci && npm test`, `python3 -I tools/offline.py`,
   `python3 -I tests/browser/offline.py`, `python3 -I tests/browser/drive.py`, `python3 -I tests/browser/explain.py` (needs Playwright).
3. Copy the build over the root (`cp -a src/dist-offline/. .`), delete root files that no longer exist, commit, push `main`.
4. The phone app updates after it is opened once online, then closed and reopened.

## Rules
- The repository is public. Never commit opening lines, backups or other personal data. `site/seed.js` stays empty.
- The same `site/` code also runs as a private claude.ai artifact titled "Chess Drill". Ask whether a change
  should go there too. Update only the changed files, and leave its `seed.js` alone.
- `tools/make_seed.js` needs a `repertoire/` folder of PGN files, which is deliberately not here.
- `offline/claude-api.js` calls the Claude API with a key the owner types into the app. Never ask for the key,
  and never put one in a file.
- Sign-in, real Claude API calls, the Home Screen app and Safari have only been tested against stand-ins in Chromium.
