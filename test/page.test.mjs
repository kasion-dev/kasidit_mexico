import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { startWorker } from "./worker.mjs";

let w;
before(async () => {
  w = await startWorker();
});
after(() => w.stop());

test("http leads to https, with the same path", async () => {
  const res = await w.fetch("http://mexico.kasion.dev/log?month=2026-12", { redirect: "manual" });
  assert.deepEqual([res.status, res.headers.get("location")], [301, "https://mexico.kasion.dev/log?month=2026-12"]);
});

test("the page carries the safety headers, and local work stays on http", async () => {
  const res = await w.fetch("https://mexico.kasion.dev/");
  const h = Object.fromEntries(res.headers);
  assert.match(await res.text(), /app/);
  assert.deepEqual([h["x-content-type-options"], h["x-frame-options"], h["content-security-policy"]], ["nosniff", "DENY", "frame-ancestors 'none'"]);
  assert.ok(h["referrer-policy"] && h["strict-transport-security"]);
  assert.equal(h["cross-origin-opener-policy"], undefined); // it would break the Google window
  const local = await w.fetch("http://localhost/");
  assert.deepEqual([local.status, local.headers.get("strict-transport-security")], [200, null]);
});

test("page requests go through the Worker at all", () => {
  assert.match(readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8"), /"run_worker_first": true/);
});

/** Contrast of two #rrggbb colours (WCAG). */
function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test("grey text can be read on every ground", () => {
  const css = readFileSync(new URL("../frontend/src/styles.css", import.meta.url), "utf8");
  const color = (name) => css.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`))[1];
  for (const text of ["dim", "faint"]) {
    for (const ground of ["bg", "card", "inner"]) assert.ok(contrast(color(text), color(ground)) >= 4.5, `${text} on ${ground}`);
  }
  assert.ok(contrast(color("on-accent"), color("accent")) >= 4.5);
});

test("every picture the page and the manifest name exists in the stated size", () => {
  const read = (f, enc) => readFileSync(new URL("../frontend/" + f, import.meta.url), enc);
  const html = read("index.html", "utf8");
  const icons = JSON.parse(read("public/manifest.webmanifest", "utf8")).icons.map((i) => [i.src, i.sizes]);
  assert.ok(icons.some(([, sizes]) => sizes === "512x512"));
  const touch = html.match(/apple-touch-icon" sizes="([^"]+)" href="([^"]+)"/);
  for (const [src, sizes] of [...icons, [touch[2], touch[1]]]) {
    const file = read("public" + src);
    if (src.endsWith(".png")) assert.equal(`${file.readUInt32BE(16)}x${file.readUInt32BE(20)}`, sizes, src);
  }
  const og = html.match(/og:image" content="https:\/\/[^/]+(\/[^"]+)"/);
  assert.deepEqual([...read("public" + og[1]).subarray(0, 2)], [0xff, 0xd8]); // a JPEG
});
