// `npm run test:browser`: the built app in a real browser, with invented data.
import assert from "node:assert/strict";
import { after, afterEach, before, test } from "node:test";
import { makeBlank, today } from "../frontend/src/lib/model.js";
import { makeBlank as blankMoney } from "../frontend/src/money/model.js";
import { focusInside, startApp, tooWide, until } from "./app.mjs";

const LOCAL = "u:user-1:mexico_state";
const LONG = "บัตรเครดิตธนาคารสีเขียว ผ่อนโน้ตบุ๊กและมือถือเครื่องใหม่";
const day = today();
const all = { id: "x", name: LONG, title: LONG, note: LONG + "\n" + LONG.replace(/ /g, ""), cur: "MXN", date: day };
const state = {
  ...makeBlank(),
  homes: [{ ...all, status: "current", address: LONG, rent: 100, rentDay: 5, included: LONG, tenantPays: LONG }],
  contacts: [{ ...all, role: LONG, phone: "5512345678" }],
  services: [{ ...all, provider: LONG, number: LONG, cost: 5, cycle: "month", dueDay: 5, phone: "5512345678" }],
  items: [{ ...all, shop: LONG, price: 10, status: "have", url: "example.com/thing" }],
  logs: [{ ...all, cat: "กิน", amount: 12, place: LONG }],
  places: [{ ...all, status: "want" }],
  plans: [{ ...all, status: "todo", cat: "บ้าน", links: LONG + " | https://example.com/" + "a".repeat(60) }],
};
const money = { ...blankMoney(), debts: [{ id: "d", name: LONG, monthly: 1000, balance: 50000, apr: 20 }] };
for (const m of Object.values(money.months)) m.income.push({ id: "p", name: LONG, amount: 40000, cur: "MXN" });

let app;
let page;
before(async () => {
  app = await startApp();
});
after(() => app.stop());
afterEach(async () => {
  assert.deepEqual(page.errors, []);
  await page.context().close();
});
const open = async (path = "/", opts) => {
  page = await app.device(opts);
  await page.goto(app.url + path);
};
const save = () => page.getByRole("dialog").getByRole("button", { name: "บันทึก", exact: true });
const logs = async () => (await app.stored("mexico_state"))?.logs || [];

test("opens with an old sign-in while Google cannot be reached, and sends the changes later", async () => {
  await app.store("mexico_state", state);
  const google = { down: true };
  await open("/log", { expired: true, google, local: { [LOCAL]: state } });
  await page.getByText(LONG).first().waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: "+ กิน" }).click();
  await page.getByLabel("อะไร").fill("offline taco");
  await save().click();
  google.down = false;
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await until(async () => (await logs()).some((l) => l.title === "offline taco"));
});

test("shows the data at once while Google gives no answer", async () => {
  await app.store("mexico_state", state);
  const google = {};
  await open("/log", { google });
  await page.getByText(LONG).first().waitFor();
  google.silent = true;
  await page.reload({ waitUntil: "commit" });
  await page.getByText(LONG).first().waitFor({ timeout: 5000 });
});

test("a wrong file changes nothing, the app's own export replaces the data", async () => {
  await app.store("mexico_state", state);
  await open("/log?sheet=account");
  const choose = (value) => page.locator("input[type=file]").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(value)) });
  await page.getByText("ซิงก์แล้ว", { exact: true }).waitFor();
  for (const wrong of [money, {}, { logs: {} }]) {
    await choose(wrong);
    await page.getByText("ไฟล์นี้ไม่ใช่ไฟล์สำรองของ Kasidit Mexico").first().waitFor();
  }
  await page.waitForTimeout(1000);
  assert.equal((await logs()).length, 1);
  await choose({ ...state, logs: [...state.logs, { id: "y", title: "from the file", cat: "กิน", date: day }] });
  await until(async () => (await logs()).length === 2);
});

test("an entry saved without a date lands on today; two quick presses save it once", async () => {
  await app.store("mexico_state", { ...state, logs: [{ id: "old", title: "undated", cat: "กิน", amount: 5, cur: "MXN", date: "" }] });
  await open("/log?month=abc");
  await page.getByText("undated").waitFor();
  await page.getByText("ไม่มีวันที่").waitFor();
  assert.doesNotMatch(await page.locator("main").innerText(), /undefined|NaN/);
  await page.getByRole("button", { name: "+ กิน" }).click();
  await page.getByLabel("อะไร").fill("taco");
  await page.getByLabel("จ่าย", { exact: true }).fill("90");
  await page.getByLabel("วันที่").fill("");
  await save().evaluate((el) => {
    el.click();
    el.click();
  });
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.getByText("$95").first().waitFor();
  await until(async () => (await logs()).length > 1);
  assert.deepEqual((await logs()).map((l) => [l.title, l.date]), [["taco", day], ["undated", ""]]);
});

test("long names do not make a phone page wider than the screen", async () => {
  await app.store("mexico_state", state);
  await app.store("money_state", money);
  await open();
  for (const path of ["/", "/plans", "/money", "/home", "/items", "/log", "/places"]) {
    await page.goto(app.url + path);
    await page.getByText(LONG.slice(0, 20)).first().waitFor();
    assert.equal(await tooWide(page), 0, path);
  }
  await page.goto(app.url + "/items");
  assert.equal(await page.getByLabel("เปิดลิงก์สินค้า").getAttribute("href"), "https://example.com/thing");
});

test("a primary button has dark text of normal size; a tap on the word 'rating' gives no star", async () => {
  await app.store("mexico_state", state);
  await open("/places?filter=been");
  const add = page.getByRole("button", { name: "เพิ่มที่" });
  assert.equal(await add.evaluate((el) => getComputedStyle(el).color), "rgb(11, 14, 20)");
  assert.equal(await add.evaluate((el) => getComputedStyle(el).fontSize), "15px"); // small text is hard to read on a phone
  await add.click();
  await page.getByText("ให้คะแนน").click();
  assert.doesNotMatch(await page.getByLabel("1 ดาว").getAttribute("class"), /text-warn/);
  await page.getByLabel("4 ดาว").click();
  assert.match(await page.getByLabel("1 ดาว").getAttribute("class"), /text-warn/);
});

test("two quick taps on cancel close the sheet and stay on the tab; two sheets at once do no harm", async () => {
  await app.store("mexico_state", state);
  await open("/log");
  await page.locator("nav:visible").getByRole("button", { name: "ที่เที่ยว" }).click();
  await page.getByRole("button", { name: "เพิ่มที่" }).click();
  await page.getByRole("button", { name: "ยกเลิก" }).evaluate((el) => {
    el.click();
    el.click();
  });
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.waitForTimeout(300);
  assert.equal(new URL(page.url()).pathname, "/places");
  await page.getByRole("button", { name: "เพิ่มที่" }).click();
  await page.getByRole("button", { name: "ยกเลิก" }).click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await page.goto(app.url + "/log?edit=new&sheet=account");
  await page.getByRole("dialog").nth(1).getByRole("button").first().focus(); // page.errors is checked after every test
});

test("a sheet takes the keyboard focus, keeps it and gives it back", async () => {
  await app.store("mexico_state", state);
  await open("/log");
  const row = page.getByRole("button", { name: LONG }).first();
  await row.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog").waitFor();
  for (let i = 0; i < 40; i++) {
    assert.ok(await focusInside(page), "after " + i);
    await page.keyboard.press(i < 30 ? "Tab" : "Shift+Tab");
  }
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "detached" });
  assert.ok(await row.evaluate((el) => el === document.activeElement));
});

// Playwright's "offline" stops Firefox before the service worker is asked. With the server really gone it works there too.
const noOffline = process.env.BROWSER === "firefox";
test("starts without a network on any tab and keeps what is entered", { skip: noOffline }, async () => {
  await app.store("mexico_state", state);
  await open("/", { offlineReady: true });
  await page.getByText(LONG).first().waitFor();
  await until(() => page.evaluate(async () => Boolean(navigator.serviceWorker.controller && (await caches.match("/")))));
  await page.context().setOffline(true);
  await page.goto(app.url + "/log");
  await page.getByRole("button", { name: "+ กิน" }).click();
  await page.getByLabel("อะไร").fill("metro taco");
  await save().click();
  await page.getByText("metro taco").waitFor();
  await page.reload();
  await page.getByText("metro taco").waitFor();
  assert.equal(await page.evaluate(async () => (await (await caches.open("app-1")).keys()).filter((r) => r.url.includes("/api/")).length), 0);
  await page.context().setOffline(false);
  await until(async () => (await logs()).some((l) => l.title === "metro taco"));
});
