// Who used this device last. Firebase asks Google before it says who is signed
// in, which takes up to a minute on a weak connection. The data is here already,
// so the app opens with the last person at once and corrects itself if Google
// says otherwise.
//
// The same file is used in kasidit-money and kasidit_mexico: keep the copies equal.
const KEY = "last_user";

export function lastUser(storage) {
  try {
    const user = JSON.parse(storage.getItem(KEY));
    return user?.uid ? user : null;
  } catch {
    return null;
  }
}

/**
 * Firebase has said who is signed in (`null` = nobody). Nothing here may wait
 * for the network: after an hour the token has to be renewed, and that fails
 * without a connection. sync.js asks for a token itself and tries again later.
 */
export function onUserKnown(user, { setUser, leaveGuest, setLoading, storage }) {
  try {
    if (user) {
      const { uid, email, displayName, photoURL } = user;
      storage.setItem(KEY, JSON.stringify({ uid, email, displayName, photoURL }));
    } else storage.removeItem(KEY);
  } catch {
    // Storage full or blocked: the next start waits for Google, as before.
  }
  setUser(user);
  if (user) leaveGuest();
  setLoading(false);
}
