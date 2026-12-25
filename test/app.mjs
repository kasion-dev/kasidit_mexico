// Starts the real app for test/browser.mjs: the built frontend behind the
// Worker, a local empty database, and a person who is signed in to an invented
// Firebase project. Nothing leaves this machine.
//
// The same file is used in kasidit-money and kasidit_mexico: keep the copies equal.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as engines from "playwright-core";
import { OWNER, startWorker } from "./worker.mjs";

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webmanifest": "application/manifest+json" };
const API_KEY = "test-key";

export async function startApp() {
  const dist = mkdtempSync(path.join(tmpdir(), "app-dist-"));
  const frontend = fileURLToPath(new URL("../frontend/", import.meta.url));
  execFileSync(process.execPath, ["node_modules/vite/bin/vite.js", "build", "--outDir", dist, "--logLevel", "error"], {
    cwd: frontend,
    env: { ...process.env, VITE_FIREBASE_API_KEY: API_KEY, VITE_FIREBASE_PROJECT_ID: "test", VITE_FIREBASE_AUTH_DOMAIN: "auth.invalid", VITE_FIREBASE_APP_ID: "test" },
    stdio: "inherit",
  });
  const today = new Date().toISOString().slice(0, 10);
  const worker = await startWorker(
    () => Response.json([{ date: today, base: "THB", quote: "MXN", rate: 0.58 }]),
    (request) => {
      // Like the real one: an address without a file gets the page.
      let file = path.join(dist, new URL(request.url).pathname);
      if (!existsSync(file) || statSync(file).isDirectory()) file = path.join(dist, "index.html");
      return new Response(readFileSync(file), { headers: { "content-type": TYPES[path.extname(file)] || "application/octet-stream", "cache-control": "public, max-age=0, must-revalidate" } });
    },
    Number(process.env.PORT) || 0
  );
  const url = `http://localhost:${(await worker.mf.ready).port}`;
  const browser = await engines[process.env.BROWSER || "chromium"].launch({ executablePath: process.env.CHROME_PATH || undefined });

  return {
    url,
    worker,
    async stop() {
      await browser.close();
      await worker.stop();
      rmSync(dist, { recursive: true });
    },
    /** What the server holds for `key`. */
    async stored(key) {
      const row = await worker.db.prepare("SELECT value FROM kv WHERE key = ?").bind(key).first();
      return row && JSON.parse(row.value);
    },
    async store(key, value) {
      await worker.db.prepare("INSERT OR REPLACE INTO kv (user_id, key, value, email) VALUES ('user-1', ?, ?, ?)").bind(key, JSON.stringify(value), OWNER).run();
    },
    /** A signed-in device. `google.down` cuts it off from Google, `google.silent` leaves every question to it open; `expired` = last used more than an hour ago. */
    async device({ width = 390, expired = false, google = {}, local = {}, offlineReady = false } = {}) {
      const token = await worker.token();
      const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: offlineReady ? "allow" : "block" });
      await context.route((u) => u.hostname !== "localhost", (route) => {
        const to = route.request().url();
        if (google.down) return route.abort();
        if (google.silent) return; // reachable, but no answer ever comes
        if (to.includes("securetoken")) return route.fulfill({ json: { access_token: token, id_token: token, refresh_token: "r", expires_in: "3600", user_id: "user-1" } });
        if (to.includes("accounts:lookup")) return route.fulfill({ json: { users: [{ localId: "user-1", email: OWNER, emailVerified: true }] } });
        return route.abort();
      });
      const user = {
        uid: "user-1", email: OWNER, emailVerified: true, isAnonymous: false, providerData: [], createdAt: "1", lastLoginAt: "1", apiKey: API_KEY, appName: "[DEFAULT]",
        stsTokenManager: { refreshToken: "r", accessToken: token, expirationTime: Date.now() + (expired ? -1000 : 3.6e6) },
      };
      await context.addInitScript((items) => {
        if (localStorage.getItem("test-started")) return;
        for (const [k, v] of Object.entries(items)) localStorage.setItem(k, JSON.stringify(v));
        localStorage.setItem("test-started", "1");
      }, { [`firebase:authUser:${API_KEY}:[DEFAULT]`]: user, ...local });
      const page = await context.newPage();
      page.errors = [];
      page.on("pageerror", (e) => page.errors.push(String(e)));
      page.on("dialog", (d) => d.accept());
      return page;
    },
  };
}

/** Try until `check` gives something true. */
export async function until(check, ms = 15000) {
  for (const end = Date.now() + ms; ; ) {
    const got = await check();
    if (got) return got;
    if (Date.now() > end) throw new Error("did not happen: " + check);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** How far the page is wider than the window. */
export const tooWide = (page) => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
export const focusInside = (page) => page.evaluate(() => Boolean(document.activeElement.closest("[role=dialog]")));
