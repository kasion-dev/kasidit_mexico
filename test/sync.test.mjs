import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { KV_KEY, byAreaAndName, daysUntil, isBackup, logsInMonth, makeBlank, mergeMexico, nextCharge, nextDueDate, normalize, qtyOf, rateFor, removeRow, today, upsert } from "../frontend/src/lib/model.js";
import { createSync } from "../frontend/src/lib/sync.js";
import { applyLiveRate, makeBlank as blankMoney, updateMonth } from "../frontend/src/money/model.js";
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

const place = (id, name, more) => ({ id, name, area: "A", query: name, status: "want", ...more });
const addPlaces = (...rows) => (s) => ({ ...normalize(s), places: [...normalize(s).places, ...rows] });

test("a place ticked on cdmx.kasion.dev while the list is imported here stays one row", async () => {
  await save(addPlaces(place("old", "Park"))(makeBlank()));
  const app = await open();
  await save(addPlaces(place("site", "Museum", { status: "been", date: "2026-12-24", updatedAt: 2 }))(await load()));
  app.update(addPlaces(place("app-1", "Museum"), place("app-2", "Zoo")));
  await app.sync();
  const { places } = await load();
  assert.deepEqual(places.map((p) => p.name).sort(), ["Museum", "Park", "Zoo"]);
  const museum = places.find((p) => p.name === "Museum");
  assert.deepEqual([museum.id, museum.status, museum.date], ["site", "been", "2026-12-24"]);
});

test("the list imported on two devices at the same time is there once, with what was typed on both", async () => {
  const [a, b] = [await open(), await open()];
  a.update(addPlaces(place("a1", "Museum", { note: "closed on Monday" }), place("a2", "Zoo")));
  b.update(addPlaces(place("b1", "Museum", { status: "been", date: "2026-12-24", note: "go early", cost: 90 }), place("b2", "Zoo")));
  await a.sync();
  await b.sync();
  await a.sync(true);
  const { places } = await load();
  assert.deepEqual(places.map((p) => [p.id, p.status]).sort(), [["a1", "been"], ["a2", "want"]]);
  const museum = places.find((p) => p.id === "a1");
  assert.deepEqual([museum.cost, museum.note.split("\n").sort()], [90, ["closed on Monday", "go early"]]);
  assert.deepEqual(ids(a.get().places), ["a1", "a2"]);
});

test("two places that were given the same name on purpose both stay", async () => {
  await save(addPlaces(place("1", "Café"), place("2", "Café"))(makeBlank()));
  const app = await open();
  await save({ ...(await load()), logs: [{ id: "x", name: "x" }] });
  app.update(addPlaces(place("3", "Zoo")));
  await app.sync();
  assert.deepEqual(ids((await load()).places), ["1", "2", "3"]);
});

test("two visits to places of the same name, and places without a name, are never made one", async () => {
  const [a, b] = [await open(), await open()];
  a.update(addPlaces(place("a1", "Café", { status: "been", date: "2026-12-20", cost: 90 }), place("a2", undefined, { note: "x" })));
  b.update(addPlaces(place("b1", "Café", { status: "been", date: "2026-12-24", cost: 50 }), place("b2", undefined, { note: "y" })));
  await a.sync();
  await b.sync();
  const { places } = await load();
  assert.deepEqual(ids(places), ["a1", "a2", "b1", "b2"]);
  assert.deepEqual(places.map((p) => p.cost).filter(Boolean).sort(), [50, 90]);
});

test("the places list can be sorted when places have no name", () => {
  const rows = [place("1", "Zoo"), place("2"), place("3"), place("4", "Museum")];
  assert.deepEqual(rows.sort(byAreaAndName).map((p) => p.id), ["2", "3", "4", "1"]);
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

test("a yearly service is charged once a year, a one-time or free one not again", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T12:00:00") });
  const next = (s) => nextCharge({ dueDay: 28, start: "2026-06-28", ...s });
  assert.deepEqual(["month", undefined, "year", "once", "free"].map((cycle) => next({ cycle })), ["2026-12-28", "2026-12-28", "2027-06-28", null, null]);
  assert.equal(next({ cycle: "year", start: "2025-12-28" }), "2026-12-28");
  assert.equal(next({ cycle: "year", start: "2028-02-10", dueDay: 31 }), "2028-02-29");
  assert.deepEqual([next({ cycle: "year", start: "" }), next({ dueDay: "" })], [null, null]);
});

test("a log entry without a date is shown and counted in the current month", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-25T12:00:00") });
  const logs = [{ id: "none", date: "" }, { id: "missing" }, { id: "dec", date: "2026-12-01" }, { id: "nov", date: "2026-11-30" }];
  assert.deepEqual(ids(logsInMonth(logs, "2026-12")), ["dec", "missing", "none"]);
  assert.deepEqual(ids(logsInMonth(logs, "2026-11")), ["nov"]);
});

test("a past month is converted at its own rate", () => {
  let money = updateMonth(blankMoney(), "2026-09", (m) => ({ ...m, rate: 0.5 }));
  money = applyLiveRate(money, { rate: 0.6, day: "2026-12-01", source: "ecb" }, "2026-12");
  assert.deepEqual(["2026-09", "2026-11", "2026-12", "2020-01"].map((ym) => rateFor(money, ym, 0.4)), [0.5, 0.5, 0.6, 0.5]);
  assert.equal(rateFor(null, "2026-12", 0.4), 0.4);
});

test("only an export of this app can be imported", () => {
  const own = add("logs", "a")(makeBlank());
  assert.equal(isBackup(JSON.parse(JSON.stringify(own))), true);
  assert.equal(isBackup({ homes: [{ id: "h" }] }), true); // from before a list was added
  for (const other of [null, [], {}, "x", JSON.parse(JSON.stringify(blankMoney())), { ...own, months: {} }, { ...own, logs: {} }, { ...own, items: [null] }, { settings: { rate: 1 } }]) {
    assert.equal(isBackup(other), false, JSON.stringify(other));
  }
});
