import assert from "node:assert/strict";
import { test } from "node:test";
import { signInError } from "../frontend/src/lib/signInError.js";
import { lastUser, onUserKnown } from "../frontend/src/lib/signedIn.js";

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

/** What the app sees: `seen` holds the user, the waiting line and the guest mode. */
function app() {
  const [seen, kept] = [{ loading: true }, new Map()];
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  return { seen, storage, setUser: (u) => (seen.user = u), setLoading: (v) => (seen.loading = v), leaveGuest: () => (seen.guest = false) };
}
const user = { uid: "u", email: "a@example.com", displayName: "A", photoURL: null, getIdToken: () => Promise.reject(firebase("auth/network-request-failed")) };

test("a known person gets in although no new token can be fetched", () => {
  const a = app();
  onUserKnown(user, a);
  assert.deepEqual(a.seen, { user, loading: false, guest: false });
});

test("the next start knows the person at once, until they sign out", () => {
  const a = app();
  assert.equal(lastUser(a.storage), null);
  onUserKnown(user, a);
  assert.deepEqual(lastUser(a.storage), { uid: "u", email: "a@example.com", displayName: "A", photoURL: null });
  onUserKnown(null, a);
  assert.deepEqual([lastUser(a.storage), a.seen.user, a.seen.loading], [null, null, false]);
  a.storage.setItem("last_user", "{broken");
  assert.equal(lastUser(a.storage), null);
});

test("blocked storage does not keep anyone out", () => {
  const blocked = () => {
    throw new Error("blocked");
  };
  const a = { ...app(), storage: { getItem: blocked, setItem: blocked, removeItem: blocked } };
  onUserKnown(user, a);
  assert.deepEqual([lastUser(a.storage), a.seen.loading], [null, false]);
});
