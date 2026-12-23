# Mahjong Calculator

Score keeper for Hong Kong and riichi mahjong. Static PWA on GitHub Pages: https://alexknight0.github.io/mahjong-calculator/

- `scoring.js`: pure scoring functions. Test: `node tests/scoring.test.mjs`
- `tests/ui.py`: Playwright test (`~/projects/ai-tool-venv/bin/python tests/ui.py`)
- `tests/render_icons.py`: renders `icon.svg` to `icons/`

Sync: optional Google sign-in copies sessions and photos to Firestore (`sync.js`, rules in `firestore.rules`). Test: `tests/sync.py`.
