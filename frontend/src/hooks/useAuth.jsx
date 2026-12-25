import { createContext, useContext, useEffect, useState } from "react";
import { onIdTokenChanged, signInWithPopup, signOut } from "firebase/auth";
import { auth, googleProvider, firebaseConfigured } from "../lib/firebase";
import { lastUser, onUserKnown } from "../lib/signedIn";

const AuthContext = createContext(null);

export async function getFreshIdToken() {
  if (!auth) return null;
  await auth.authStateReady();
  return auth.currentUser ? auth.currentUser.getIdToken() : null;
}

const GUEST_FLAG = "kmx_guest";

// Guest mode: no sign-in, data stays in this browser's localStorage only
// (the Worker rejects every request without a Firebase token).
const GUEST_USER = { uid: "guest", email: "ไม่ได้ล็อกอิน", photoURL: null, isGuest: true };

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => (firebaseConfigured ? lastUser(localStorage) : null));
  const [guest, setGuest] = useState(() => {
    try {
      return localStorage.getItem(GUEST_FLAG) === "1";
    } catch {
      return false;
    }
  });
  const [loading, setLoading] = useState(firebaseConfigured && !user);

  useEffect(() => {
    if (!firebaseConfigured) {
      setLoading(false);
      return;
    }
    return onIdTokenChanged(auth, (nextUser) => onUserKnown(nextUser, { setUser, leaveGuest, setLoading, storage: localStorage }));
  }, []);

  function enterGuest() {
    try {
      localStorage.setItem(GUEST_FLAG, "1");
    } catch {}
    setGuest(true);
  }

  function leaveGuest() {
    try {
      localStorage.removeItem(GUEST_FLAG);
    } catch {}
    setGuest(false);
  }

  async function signInWithGoogle() {
    await signInWithPopup(auth, googleProvider);
  }

  async function signOutUser() {
    if (guest) return leaveGuest();
    await signOut(auth);
  }

  const effectiveUser = user || (guest ? GUEST_USER : null);

  return (
    <AuthContext.Provider value={{ user: effectiveUser, loading, signInWithGoogle, signOutUser, enterGuest, firebaseConfigured }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
