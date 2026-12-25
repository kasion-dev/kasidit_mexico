// The cases in money-cases.json are the same in kasidit-money and
// kasidit_mexico: the same input must give the same numbers in both apps.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { buildSchedule, debtPriority, debtsAt, getMonth, makeBlank, normalize, payoffMonth, summarize } from "../frontend/src/money/model.js";

const cases = JSON.parse(readFileSync(new URL("./money-cases.json", import.meta.url)));

for (const c of cases) {
  test(c.name, () => {
    const state = normalize(c.state, makeBlank());
    for (const [ym, want] of Object.entries(c.expect)) {
      const sum = summarize(getMonth(state, ym), state);
      for (const [k, v] of Object.entries(want)) assert.ok(Math.abs(sum[k] - v) < 1e-6, `${ym} ${k}: ${sum[k]}, expected ${v}`);
    }
    const schedule = buildSchedule(state, "2029-08");
    for (const [id, ym] of Object.entries(c.payoff)) assert.equal(payoffMonth(schedule, id), ym);
    for (const [ym, ids] of Object.entries(c.priority)) {
      assert.deepEqual(debtPriority(debtsAt(state.debts, getMonth(state, ym))).map((d) => d.id), ids, ym);
    }
  });
}

// Only where both projects are checked out next to each other.
const money = new URL("../../kasidit-money/", import.meta.url);
test("the copied files equal the originals in kasidit-money", { skip: !existsSync(money) }, () => {
  const read = (url) => readFileSync(url, "utf8").replace('"../data/constants.js"', '"./constants.js"');
  for (const [copy, original] of [
    ["../frontend/src/money/model.js", "frontend/src/lib/model.js"],
    ["../frontend/src/money/constants.js", "frontend/src/data/constants.js"],
    ["../frontend/src/lib/sync.js", "frontend/src/lib/sync.js"],
    ["../frontend/src/lib/signInError.js", "frontend/src/lib/signInError.js"],
    ["../frontend/src/lib/signedIn.js", "frontend/src/lib/signedIn.js"],
    ["../frontend/src/components/Sheet.jsx", "frontend/src/components/Sheet.jsx"],
    ["../frontend/public/sw.js", "frontend/public/sw.js"],
    ["./signin.test.mjs", "test/signin.test.mjs"],
    ["./app.mjs", "test/app.mjs"],
    ["../frontend/src/hooks/useSyncedState.js", "frontend/src/hooks/useSyncedState.js"],
    ["./money-cases.json", "test/money-cases.json"],
  ]) {
    assert.equal(read(new URL(copy, import.meta.url)), read(new URL(original, money)), copy);
  }
});
