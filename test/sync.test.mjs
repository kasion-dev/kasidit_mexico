import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { KV_KEY, daysUntil, makeBlank, mergeMexico, nextDueDate, normalize, qtyOf, removeRow, today, upsert } from "../frontend/src/lib/model.js";
import { createSync } from "../frontend/src/lib/sync.js";
import { startWorker } from "./worker.mjs";

const PATH = "/api/kv/" + KV_KEY;
let w;
let headers;
beforeEach(async () => {
  w = await startWorker();
  headers = { Authorization: "Bearer " + (await w.token()) };
});
afterEach(() => w.stop());

/** cdmx.kasion.dev and older copies of this app: read, then save everything without naming a version. */
const load = async () => (await (await w.fetch(PATH, { headers })).json()).value;
const save = async (value) => assert.equal((await w.fetch(PATH, { method: "PUT", headers, body: JSON.stringify(value) })).status, 200);

async function open() {
  const m = new Map();
  const d = createSync({
    url: PATH,
    storageKey: "u:user-1:" + KV_KEY,
    initial: makeBlank(),
    merge: mergeMexico,
    getToken: async () => headers.Authorization.slice(7),
    fetch: (...a) => w.fetch(...a),
    storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) },
    delay: 1e6, // the tests call sync() themselves
    retry: 1e6,
  });
  await d.sync(true);
  return d;
}
const add = (list, id) => (s) => upsert(normalize(s), list, { id, name: id });
const ids = (rows) => rows.map((x) => x.id).sort();

test("two devices open at the same time keep each other's records", async () => {
  await save(add("logs", "first")(makeBlank()));
  const [a, b] = [await open(), await open()];
  a.update(add("logs", "a"));
  b.update((s) => removeRow(add("logs", "b")(s), "logs", "first"));
  await Promise.all([a.sync(), b.sync()]);
  assert.deepEqual(ids((await load()).logs), ["a", "b"]);
});

test("a save after cdmx.kasion.dev changed the record keeps the visited place and the trip budget", async () => {
  await save(add("places", "museum")(makeBlank()));
  const app = await open();
  const site = await load();
  await save({ ...site, places: [{ ...site.places[0], status: "been", visits: [{ date: "2026-12-01" }] }], settings: { ...site.settings, trip: { countA: 2 } } });
  app.update(add("plans", "visa"));
  app.update((s) => ({ ...s, financeChecks: { "2026-12": ["rent"] } }));
  await app.sync();
  const now = await load();
  assert.deepEqual([now.places[0].status, now.settings.trip.countA, now.plans[0].id, now.financeChecks["2026-12"]], ["been", 2, "visa", ["rent"]]);
});

test("ticks made on two devices in one month's checklist are both kept", async () => {
  await save({ ...makeBlank(), financeChecks: { "2026-12": ["rent"] } });
  const [a, b] = [await open(), await open()];
  const tick = (list) => (s) => ({ ...s, financeChecks: { "2026-12": list } });
  a.update(tick(["rent", "debt"]));
  b.update(tick(["save"]));
  await a.sync();
  await b.sync();
  assert.deepEqual((await load()).financeChecks["2026-12"].sort(), ["debt", "save"]);
});

test("money_state stays read-only here", async () => {
  assert.equal((await w.fetch("/api/kv/money_state", { method: "PUT", headers, body: "{}" })).status, 405);
});

test("an item with quantity 0 counts as none, one without a quantity as one", () => {
  assert.deepEqual([0, "0", "", undefined, null, 3].map((qty) => qtyOf({ qty })), [0, 0, 1, 1, 1, 3]);
});

test("a due day after the end of the month falls on its last day", (t) => {
  for (const [now, day, want] of [
    ["2027-02-10T12:00:00", 31, "2027-02-28"],
    ["2026-12-31T23:30:00", 5, "2027-01-05"],
    ["2027-01-31T12:00:00", 30, "2027-02-28"],
    ["2026-11-30T12:00:00", 31, "2026-11-30"],
  ]) {
    t.mock.timers.enable({ apis: ["Date"], now: new Date(now) });
    assert.equal(nextDueDate(day), want);
    assert.equal(today(), now.slice(0, 10));
    assert.ok(daysUntil(want) >= 0);
    t.mock.timers.reset();
  }
});
