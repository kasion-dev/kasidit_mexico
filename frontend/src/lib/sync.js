// ---------------------------------------------------------------------------
// Keeps one JSON document in step between this device and /api/kv/:key.
//
// The whole app state is one document, so two devices that each save their own
// copy would erase each other's work. Every save therefore names the server
// version it started from (`x-base-rev`). When the server has moved on it
// answers 409 with its current copy; both sets of changes are merged and the
// result is sent again.
//
// The same file is used in kasidit-money and kasidit_mexico: keep the copies equal.
// ---------------------------------------------------------------------------

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// Rows are matched by id, so ids must be there and differ: two rows sharing one would become one.
const isRows = (v) => Array.isArray(v) && v.every((x) => isObj(x) && x.id != null) && new Set(v.map((x) => x.id)).size === v.length;

/** Same content? A key holding undefined counts as absent, as it does in JSON. */
export function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[k], b[k])) return false;
  return true;
}

// Fields that only mean something together: an amount merged with the other
// device's currency would be a wrong number.
const UNITS = [
  ["amount", "cost", "price", "rent", "deposit", "cur"],
  ["balance", "startYm"],
  ["rate", "rateManual", "day", "source"],
];

function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj?.[k] !== undefined) out[k] = obj[k];
  return out;
}

function mergeUnit(base, local, remote) {
  if (same(local, remote) || same(remote, base)) return local;
  if (same(local, base)) return remote;
  if (remote.rateManual && !local.rateManual) return remote; // typed by hand beats the daily rate
  return local;
}

function mergeRows(base, local, remote) {
  const byId = (rows) => new Map((rows || []).map((x) => [x.id, x]));
  const [b, l, r] = [byId(base), byId(local), byId(remote)];
  const unmoved = same([...b.keys()], [...l.keys()]);
  const ids = new Set(unmoved ? [...r.keys(), ...l.keys()] : [...l.keys(), ...r.keys()]);
  return [...ids].map((id) => merge3(b.get(id), l.get(id), r.get(id))).filter((x) => x !== undefined);
}

function mergeList(base, local, remote) {
  if (same(remote, base)) return local;
  if (same(local, base)) return remote;
  const has = (list, x) => (list || []).some((y) => same(x, y));
  return [...local.filter((x) => has(remote, x) || !has(base, x)), ...remote.filter((x) => !has(local, x) && !has(base, x))];
}

/**
 * Three-way merge: `base` is the copy both sides started from. A change made
 * on one side only is kept. When both changed the same field, `local` wins.
 * A record deleted on one side but edited on the other is kept.
 */
export function merge3(base, local, remote) {
  if (same(local, remote)) return local;
  if (local === undefined) return same(remote, base) ? undefined : remote;
  if (remote === undefined) return same(local, base) ? undefined : local;
  if (Array.isArray(local) && Array.isArray(remote)) {
    const b = Array.isArray(base) ? base : [];
    return isRows(local) && isRows(remote) && isRows(b) ? mergeRows(b, local, remote) : mergeList(b, local, remote);
  }
  if (isObj(local) && isObj(remote)) {
    const b = isObj(base) ? base : {};
    const out = {};
    const units = UNITS.map((keys) => mergeUnit(pick(b, keys), pick(local, keys), pick(remote, keys)));
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      const u = UNITS.findIndex((keys) => keys.includes(k));
      const v = u >= 0 ? units[u][k] : merge3(b[k], local[k], remote[k]);
      if (v !== undefined) out[k] = v;
    }
    return out;
  }
  return same(local, base) ? remote : local;
}

function checksum(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return s.length + ":" + h;
}

/**
 * One synced document.
 *
 * localStorage holds the value under `storageKey` (as it always did) and the
 * server copy it is based on under `storageKey:base`, so edits made offline are
 * merged after a reload instead of being replaced by the server copy. `sum`
 * ties the two together: if something else rewrote the value (an older version
 * of the app in another tab), the pair is not trusted and the server wins.
 *
 * Nothing is ever sent before the server copy has been read once: base.rev is
 * undefined until then.
 */
export function createSync({ url, storageKey, initial, merge = merge3, getToken, fetch, storage, onValue, onStatus, onReady, delay = 600, retry = 30000 }) {
  let value = initial;
  let base = { rev: undefined, value: initial };
  let seed = false; // the server has no row yet
  let readonly = false;
  let disposed = false;
  let running = false;
  let again = null;
  let timer = null;
  let lastPull = 0;

  const read = (k) => {
    try {
      return storage.getItem(k);
    } catch {
      return null;
    }
  };
  const parse = (s) => {
    try {
      return s ? JSON.parse(s) : null;
    } catch {
      return null;
    }
  };

  if (storageKey) {
    const raw = read(storageKey);
    const stored = parse(raw);
    if (stored != null) {
      value = stored;
      const b = parse(read(storageKey + ":base"));
      base = b && b.sum === checksum(raw) ? { rev: b.rev, value: b.value } : { rev: undefined, value: stored };
      if (base.rev == null) base.rev = undefined;
    }
  }

  function persist() {
    if (!storageKey) return;
    try {
      const raw = JSON.stringify(value);
      storage.setItem(storageKey, raw);
      if (!readonly) storage.setItem(storageKey + ":base", JSON.stringify({ rev: base.rev, sum: checksum(raw), value: base.value }));
    } catch {
      // Storage full or blocked: the server copy is still written.
    }
  }

  const status = (s) => !disposed && onStatus?.(s);
  const dirty = () => seed || !same(value, base.value);

  function schedule(ms, pull = false) {
    clearTimeout(timer);
    timer = setTimeout(() => sync(pull), ms);
  }

  function absorb(remote, rev) {
    if (remote == null) {
      base = { rev: rev ?? null, value: base.value };
      seed = true;
      return;
    }
    const next = same(value, base.value) ? merge3(value, value, remote) : merge(base.value, value, remote);
    base = { rev, value: remote };
    seed = false;
    if (next !== value) {
      value = next;
      if (!disposed) onValue?.(value);
    }
    persist();
  }

  function setReadonly() {
    readonly = true;
    status("readonly");
    if (!disposed) onReady?.();
  }

  async function exchange(pull) {
    status("syncing");
    const token = await getToken();
    if (!token) {
      status("idle");
      if (!disposed) onReady?.(); // guest: this device is the only copy
      return;
    }
    const headers = { Authorization: "Bearer " + token };
    for (let i = 0; i < 6; i++) {
      if (pull || base.rev === undefined) {
        const res = await fetch(url, { headers });
        if (!res.ok) throw new Error("http " + res.status);
        const data = await res.json();
        if (data?.owner === false) return setReadonly();
        if (disposed && !dirty()) return;
        lastPull = Date.now();
        pull = false;
        absorb(data?.value ?? null, data?.rev ?? null);
      }
      if (!dirty()) break;
      const body = JSON.stringify(value);
      const res = await fetch(url, {
        method: "PUT",
        headers: { ...headers, "Content-Type": "application/json", "x-base-rev": base.rev || "none" },
        body,
      });
      if (res.status === 403) return setReadonly();
      if (res.status === 409) {
        const data = await res.json();
        absorb(data.value, data.rev);
        continue;
      }
      if (!res.ok) throw new Error("http " + res.status);
      const data = await res.json();
      base = { rev: data.rev ?? null, value: JSON.parse(body) };
      seed = false;
      persist();
    }
    status("idle");
    if (!disposed) onReady?.();
    if (dirty()) schedule(delay);
  }

  /** Send what is waiting; with `pull`, read the server copy first. */
  async function sync(pull = false) {
    if (readonly) return;
    if (running) {
      again = again || pull;
      return;
    }
    running = true;
    clearTimeout(timer);
    timer = null;
    try {
      await exchange(pull);
    } catch {
      status("offline");
      if (!disposed) schedule(retry, pull); // a read that failed is still due
    } finally {
      running = false;
    }
    if (again !== null && !disposed) {
      const p = again;
      again = null;
      await sync(p);
    }
  }

  return {
    get: () => value,
    sync,
    /** The app came back into view or online: fetch what other devices saved. */
    refresh() {
      if (dirty() || Date.now() - lastPull > 5000) return sync(true);
    },
    /** The app is being hidden: do not wait for the typing pause. */
    flush() {
      if (timer && dirty()) return sync();
    },
    update(nextOrFn) {
      const next = typeof nextOrFn === "function" ? nextOrFn(value) : nextOrFn;
      if (next === value) return;
      value = next;
      persist();
      onValue?.(value);
      if (!readonly && storageKey) schedule(delay);
    },
    dispose() {
      disposed = true;
      const waiting = timer && dirty();
      clearTimeout(timer);
      timer = null;
      if (waiting) sync();
    },
  };
}
