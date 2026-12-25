import assert from "node:assert/strict";
import { test } from "node:test";
import { signInError } from "../frontend/src/lib/signInError.js";

// The shape Firebase throws: the code, and the code again inside the message.
const firebase = (code) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

test("closing the Google window is not an error and shows no program text", () => {
  const { type, text } = signInError(firebase("auth/popup-closed-by-user"));
  assert.equal(type, "info");
  assert.doesNotMatch(text, /firebase|auth\//i);
});

test("a window replaced by a second press says nothing", () => {
  assert.equal(signInError(firebase("auth/cancelled-popup-request")), null);
});

test("a blocked window and a lost connection say what to do", () => {
  for (const code of ["auth/popup-blocked", "auth/network-request-failed"]) {
    const { type, text } = signInError(firebase(code));
    assert.equal(type, "error");
    assert.doesNotMatch(text, /firebase|auth\//i);
  }
});

test("any other failure keeps its code, so it can be looked up", () => {
  assert.match(signInError(firebase("auth/unauthorized-domain")).text, /auth\/unauthorized-domain/);
  assert.match(signInError(new Error("boom")).text, /boom/);
  assert.match(signInError(undefined).text, /unknown error/);
});
