// Tiny router: the URL holds the whole view so refresh, share and Back restore it.
//   path          /, /plans, /home, /items, /log, /places   (tab)
//   ?filter=…     per-tab filters, search text, month… (replaceState: typing does not flood history)
//   ?edit=<id>    open edit sheet (?edit=new for a new entry)   (pushState: Back closes it)
//   ?sheet=account
import { useCallback, useEffect, useRef, useState } from "react";

const listeners = new Set();
const emit = () => listeners.forEach((f) => f());
let goingBack = false;
if (typeof window !== "undefined")
  window.addEventListener("popstate", () => {
    goingBack = false;
    emit();
  });

export function navigate(url, { replace = false } = {}) {
  if (url === location.pathname + location.search) return;
  if (replace) history.replaceState(history.state, "", url);
  else history.pushState({ kmx: 1 }, "", url);
  emit();
}

function useLocation() {
  const [, tick] = useState(0);
  useEffect(() => {
    const f = () => tick((x) => x + 1);
    listeners.add(f);
    return () => listeners.delete(f);
  }, []);
  return location;
}

export function usePath() {
  return useLocation().pathname;
}

const withParam = (key, v) => {
  const q = new URLSearchParams(location.search);
  if (v == null || v === "") q.delete(key);
  else q.set(key, String(v));
  const qs = q.toString();
  return location.pathname + (qs ? "?" + qs : "");
};

/** [value, set] mirrored in ?key=. The default is left out of the URL. push=true adds a history entry. */
export function useQueryState(key, def = "", { push = false } = {}) {
  const loc = useLocation();
  const raw = new URLSearchParams(loc.search).get(key);
  const value = raw == null ? def : raw;
  const set = useCallback(
    (v) => navigate(withParam(key, v === def ? null : v), { replace: !push }),
    [key, def, push]
  );
  return [value, set];
}

/** Close something opened with push: go Back when we opened it, else drop the param. */
export function closeParam(key) {
  if (history.state && history.state.kmx && new URLSearchParams(location.search).has(key)) {
    // The address changes a moment later: a second tap must not go back twice.
    if (!goingBack) history.back();
    goingBack = true;
  } else navigate(withParam(key, null), { replace: true });
}

/**
 * Edit sheet in the URL.
 *   find(id)       → the entry with that id (null while data is loading)
 *   makeNew(kind)  → a fresh draft, used after a refresh on ?edit=new (kind = text after "new:")
 * Returns { edit, open(entry | draft, kind?), close }.
 */
export function useEditRoute(find, makeNew, key = "edit") {
  const [param] = useQueryState(key, "");
  const draft = useRef(null);
  let edit = null;
  if (param.startsWith("new")) {
    const kind = param.includes(":") ? param.slice(param.indexOf(":") + 1) : "";
    if (!draft.current || draft.current.kind !== kind) draft.current = { kind, value: makeNew(kind) };
    edit = draft.current.value;
  } else if (param) {
    edit = find(param) || null;
  }
  const open = useCallback(
    (entry, kind = "") => {
      if (entry && entry.id) navigate(withParam(key, entry.id));
      else {
        draft.current = { kind, value: entry };
        navigate(withParam(key, kind ? "new:" + kind : "new"));
      }
    },
    [key]
  );
  const close = useCallback(() => {
    draft.current = null;
    closeParam(key);
  }, [key]);
  return { edit, open, close, param };
}
