# KATTAM: Classic Game. Unexpected Twists.

A futuristic Tic-Tac-Toe website with three modes. **Mystery Mode** is the star: every 3rd move a surprise event hits the board, chosen and announced by Google Gemini, but enforced by plain JavaScript rules so the game is always fair.

- **Mystery Mode**: Locked cell, Board shuffle, Hidden move, Double chance, AI challenge
- **Classic Mode**: 2 players on one device
- **AI Challenge**: play the computer (Easy / Medium / Hard, Hard uses minimax and never loses)
- Gemini features: event generator, live commentator, hint coach, post-match report
- Stats and match history saved in your browser (Local Storage)

## 1. Setup (first time only)

1. Install **Node.js 22 or newer** from https://nodejs.org (choose the LTS download).
2. Open a terminal in the `kattam` folder.
3. Install the dependencies:
   ```bash
   npm install
   ```
4. Create your settings file:
   ```bash
   cp .env.example .env        # Windows (Command Prompt): copy .env.example .env
   ```
5. Get a free Gemini API key at https://aistudio.google.com/apikey, then open `.env` and paste it:
   ```
   GEMINI_API_KEY=paste_your_key_here
   ```
   The `.env` file stays on your computer. The key is only used by the server and is never sent to the browser.

## 2. Run it

```bash
npm start
```

Open **http://localhost:3000**. The home screen shows "Gemini connected" when your key works.
No key? The game still works fully: events, hints, commentary and reports use built-in text.

Other commands: `npm run dev` (auto-restart while editing) and `npm test` (runs all checks).

## Folder structure

```
kattam/
├── server.js                 Express app: security headers, rate limit, static files, API
├── package.json  .env.example  .gitignore
├── src/
│   ├── config.js             Reads .env (key, model, port, limits)
│   ├── routes/api.js         The 4 AI endpoints + /api/health
│   ├── services/
│   │   ├── gemini.js         Official @google/genai client (timeout + JSON parsing)
│   │   ├── features.js       Prompts, answer validation, fallbacks for each AI feature
│   │   └── validate.js       Request validation + AI text cleaning
│   └── middleware/rateLimit.js
├── shared/                   Pure game logic used by BOTH browser and server
│   ├── engine.js             Win/draw detection, minimax AI, board symmetries
│   ├── match.js              The match state machine + every Mystery rule
│   ├── events.js             Names, rules and texts of the events
│   └── fallbacks.js          Built-in texts used when Gemini is unavailable
├── public/                   The website
│   ├── index.html  css/style.css
│   └── js/ app.js (menus, settings) · game.js (board, flow) · store.js (Local Storage)
│        sound.js (Web Audio sounds) · api.js · ui.js
└── tests/                    Game-logic fuzz tests + API tests
```

## API endpoints

| Endpoint | Purpose | Gemini does | The server/game does |
|---|---|---|---|
| `POST /api/mystery/generate` | Choose the next event | Picks one *approved, currently valid* event and writes the announcement | Validates the pick; falls back to a local choice if invalid or offline |
| `POST /api/commentary` | Short live commentary | Writes one sentence | Cleans the text; fallback lines |
| `POST /api/hint` | Strategic hint | Explains the move in simple words | **Minimax picks the move**; Gemini cannot change it |
| `POST /api/analysis` | Post-match report | Writes summary, highlights, tips | Validates structure; computed fallback |
| `GET /api/health` | Is Gemini configured? | | |

All requests are validated (400 on bad input), rate limited (default 40/minute per IP, 429 after that), and Gemini failures never reach the player: a fallback answer is returned instead.

## How Mystery Mode stays fair

- Events are due after moves 3, 6, ... (`EVENT_EVERY` in `shared/match.js`).
- Before an event is offered, the game checks it is **eligible** (enough empty cells, not already active, a player gets Double chance only once, etc.).
- **Locked cell**: random empty cell sealed for 2 moves; lifted early if it would be the only cell left.
- **Board shuffle**: rotate 90° / 180° or mirror. These are symmetries of the grid, so every winning line maps to a winning line and nobody can gain or lose a win (the tests prove this on thousands of boards).
- **Hidden move**: the next mark shows as `?` for 2 moves. It still occupies the cell and counts for wins. The computer opponent cannot peek either.
- **Double chance**: the player about to move plays twice in a row.
- **AI challenge**: a goal (take the centre, a corner or an edge, or build a threat) with a 20-second countdown. Complete it with that move to win a bonus move. Missing it costs nothing.
- Tests play 5,000 random Mystery matches and check the board is never in an invalid state.

## Changing the Gemini model

The default is `gemini-3.5-flash-lite`. If Google retires it, set a newer model in `.env`, for example `GEMINI_MODEL=gemini-3.8-flash`. See https://ai.google.dev/gemini-api/docs/models

## Adding a database later

All saving goes through the `store` object in `public/js/store.js` (`recordMatch`, `data`, `reset`). To move to a database, add routes such as `POST /api/matches` in `src/routes/`, and have `store.js` call them instead of `localStorage`.

## Project completion notes

- Browser storage is validated and repaired on load, so malformed or older saved statistics do not break the home screen.
- Board cells expose proper button semantics and become truly disabled while occupied, locked, finished, or while the computer is thinking.
- Match-history values are safely rendered, and the server sends additional browser security headers.
- The game-logic suite can be run independently with `node --test tests/game.test.js`.

## Troubleshooting

- **"Gemini offline" on the home screen**: the key is missing or wrong in `.env`. Restart `npm start` after editing it.
- **Port already in use**: set `PORT=3001` in `.env`.
- **Blank page / modules fail**: open the site through `http://localhost:3000`, not by double-clicking `index.html`.
