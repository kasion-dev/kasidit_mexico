import { useCallback, useEffect, useRef, useState } from "react";
import { getFreshIdToken } from "./useAuth";
import { createSync } from "../lib/sync";

/** The Firebase SDK keeps the token and renews it when it has expired. */
export async function getAuthToken() {
  return getFreshIdToken();
}

function readLocal(storageKey, defaultValue) {
  if (!storageKey) return defaultValue;
  try {
    const stored = localStorage.getItem(storageKey);
    if (!stored) return defaultValue;
    const parsed = JSON.parse(stored);
    return parsed == null ? defaultValue : parsed;
  } catch {
    return defaultValue;
  }
}

/**
 * useState backed by localStorage (namespaced per Firebase uid, instant and
 * offline-friendly) and kept in sync with the Worker's `/api/kv/:key`.
 *
 *  - Initial state is read synchronously from localStorage.
 *  - The server copy is read on mount and whenever the app comes back into
 *    view or online. Changes made here and elsewhere are merged (lib/sync.js).
 *  - Every update writes localStorage immediately and is sent after a short
 *    pause (typing in an input shouldn't spam the API). A save never replaces
 *    a server copy this device has not seen.
 *  - The server may answer `owner: false` (or 403 on PUT): this account is
 *    not allowed to store data. The hook then stays local-only and reports
 *    status "readonly".
 *
 * Returns [value, update, status, ready] with status "idle" | "syncing" | "offline" | "readonly".
 * `ready` turns true once the first server pull has landed (or there is no
 * server copy to wait for), so callers can safely auto-write after it.
 */
export function useSyncedState(key, defaultValue, uid, merge) {
  const storageKey = uid ? `u:${uid}:${key}` : null;
  const [value, setValue] = useState(() => readLocal(storageKey, defaultValue));
  const [status, setStatus] = useState("idle");
  const [ready, setReady] = useState(false);
  const doc = useRef(null);

  useEffect(() => {
    const d = createSync({
      url: "/api/kv/" + key,
      storageKey,
      initial: defaultValue,
      merge,
      getToken: getAuthToken,
      fetch: (...args) => fetch(...args),
      storage: localStorage,
      onValue: setValue,
      onStatus: setStatus,
      onReady: () => setReady(true),
    });
    doc.current = d;
    setValue(d.get());
    setStatus("idle");
    setReady(false);
    if (!storageKey) return;

    d.sync(true);
    const onView = () => (document.visibilityState === "hidden" ? d.flush() : d.refresh());
    document.addEventListener("visibilitychange", onView);
    window.addEventListener("focus", onView);
    window.addEventListener("online", onView);
    return () => {
      document.removeEventListener("visibilitychange", onView);
      window.removeEventListener("focus", onView);
      window.removeEventListener("online", onView);
      d.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storageKey]);

  const update = useCallback((nextOrFn) => doc.current.update(nextOrFn), []);

  return [value, update, status, ready];
}
