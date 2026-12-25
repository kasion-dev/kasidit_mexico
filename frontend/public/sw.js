// Lets the app start without a network. The page comes from the network, and
// from the last copy only when there is none (or it takes longer than SLOW_MS);
// the files in /assets/ carry a hash in their name, so a copy is never old.
// Data (/api/) and other sites are not touched.
//
// The same file is used in kasidit-money and kasidit_mexico: keep the copies equal.
const CACHE = "app-1";
const SLOW_MS = 5000;

const isAsset = (path) => path.startsWith("/assets/");
// For an address that does not exist the server answers with the page itself.
const isPage = (res) => res.ok && (res.headers.get("content-type") || "").includes("text/html");
const isFile = (res) => res.ok && !isPage(res);

/** Keep the page together with the files it names, and nothing older. */
async function keep(res) {
  const html = await res.clone().text();
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/[^"/][^"]*)"/g)].map((m) => m[1]))];
  const cache = await caches.open(CACHE);
  for (const path of files) {
    if (isAsset(path) && (await cache.match(path))) continue;
    const file = await fetch(path);
    if (isFile(file)) await cache.put(path, file);
    else if (isAsset(path)) return; // half a version is worse than the last whole one
  }
  await cache.put("/", res);
  for (const req of await cache.keys()) {
    const { pathname } = new URL(req.url);
    if (pathname !== "/" && !files.includes(pathname)) await cache.delete(req);
  }
}

async function page(event) {
  const last = await caches.match("/");
  const fresh = fetch(event.request).then((res) => {
    if (isPage(res)) event.waitUntil(keep(res.clone()).catch(() => {}));
    return res.status >= 500 && last ? last : res;
  });
  if (!last) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  const slow = new Promise((done) => setTimeout(done, SLOW_MS, last));
  return Promise.race([fresh.catch(() => last), slow]);
}

async function file(request) {
  const { pathname } = new URL(request.url);
  if (isAsset(pathname)) return (await caches.match(request)) || fetch(request);
  return fetch(request).catch(async (e) => (await caches.match(request)) || Promise.reject(e));
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(fetch("/").then((res) => isPage(res) && keep(res)));
});
self.addEventListener("activate", (event) => {
  const old = caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n))));
  event.waitUntil(old.then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;
  if (request.mode === "navigate") event.respondWith(page(event));
  else if (url.pathname !== "/sw.js") event.respondWith(file(request));
});
