# kasidit_mexico

A personal web app for organising daily life in Mexico: plans, home, belongings, a daily log and places to visit. It also shows a read-only money summary from its sister app, Kasidit Money.
React and Tailwind on a Cloudflare Worker with D1 and Gmail sign-in. The interface is in Thai.

**Live:** https://mexico.kasion.dev (Cloudflare Worker `kasidit-mexico`)

## Run

Needs Node 22 (`nvm use 22`).

```bash
npm install && (cd frontend && npm install)
cp frontend/.env.example frontend/.env.local   # then fill in the VITE_FIREBASE_* values

npm run build                    # the Worker serves dist/, which is not in git
npm run dev                      # Worker and API on http://localhost:8787
(cd frontend && npm run dev)     # in a second terminal: Vite on http://localhost:5173, sends /api to 8787
```

`npm test` checks the money figures, imports, dates, the sign-in, the page headers and two devices saving at once, with invented data in a local database.

`npm run test:browser` builds the app and tries it in a real browser: old sign-in without Google, import, long names on a phone, keyboard, start without a network.
It needs the browser once (`npx playwright-core install chromium-headless-shell`, or the path of a Chromium in `CHROME_PATH`); `BROWSER=webkit` or `firefox` runs it there. The real Google sign-in and a real phone are not covered.

Guest mode works without sign-in. Local data stays in the browser, because `OWNER_EMAILS` is not set locally.

## Deploy

By hand:

```bash
npm run build     # frontend into dist/
npm run deploy
```

## Settings

- `OWNER_EMAILS`: Worker secret, comma-separated Gmail addresses whose data is stored. Set with `npx wrangler secret put OWNER_EMAILS`. Other accounts can sign in, but their data stays in their browser. If it is missing, nobody is the owner.
- `FIREBASE_PROJECT_ID`: in `wrangler.jsonc`, the Firebase project whose sign-in tokens the Worker accepts.
- `VITE_FIREBASE_*`: in `frontend/.env.local`, the Firebase web config, built into the frontend.

## Good to know

- The D1 database `kasidit-money-db` belongs to the `kasidit-money` project, and so do its migrations. Never add or run migrations from here.
- This Worker writes only the `mexico_state` key. `money_state` is read-only here.
- `cdmx_trip_planner` (cdmx.kasion.dev) writes the same `mexico_state` record: visited places and `settings.trip`. Keep those shapes in step.
- Several devices can be open at once: each save names the server version it started from (`x-base-rev`), and the app merges when another save came first (`frontend/src/lib/sync.js`). `cdmx_trip_planner` does the same and puts its edits on top of the newer record. A save without that header still replaces the whole record.
- `frontend/src/money/` is a hand copy of the model in `kasidit-money`. Change the original first, then copy it here, or the two apps will show different totals. Keep the import line in `model.js`: its path differs. `frontend/public/sw.js`, `frontend/src/components/Sheet.jsx`, `frontend/src/hooks/useSyncedState.js`, `frontend/src/lib/sync.js`, `signInError.js` and `signedIn.js`, `test/app.mjs`, `test/signin.test.mjs` and `test/money-cases.json` are copies too; `npm test` compares them when both projects are side by side.
- The same place added here and on cdmx.kasion.dev at the same moment becomes one row (`joinPlaces` in `frontend/src/lib/model.js`), unless both rows say different things, such as another date or cost.
- The app starts without a network: `frontend/public/sw.js` keeps the last page and its files, never the data from `/api/`. The page comes from the network first, so a new version shows on the next start. The money figures need a network.
- The Worker answers every request, so it can lead http to https and add the safety headers (`page` in `src/index.js`). No `Cross-Origin-Opener-Policy`: it would break the Google window.
- Every account starts blank. Never put personal data in the code: this repository is public.
- A new hostname must be added to the authorized domains in Firebase Authentication, or sign-in fails.
