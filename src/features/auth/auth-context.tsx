"use client";

import * as React from "react";
import {
  type User,
  onAuthStateChanged,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase/client";
import {
  SESSION_CHECK_INTERVAL_MS,
  checkBrowserSessionHealth,
  clearBrowserSessionCheckpoint,
  getKeepMeSignedInPreference,
  saveBrowserSessionCheckpoint,
} from "@/lib/auth/browser-session";

interface AuthContextType {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  keepMeSignedIn: boolean;
  signUp: (
    email: string,
    password: string,
    displayName?: string,
    keepSignedIn?: boolean
  ) => Promise<User>;
  signIn: (email: string, password: string, keepSignedIn?: boolean) => Promise<User>;
  signInWithGoogle: (keepSignedIn?: boolean) => Promise<User>;
  signOut: () => Promise<void>;
}

const AuthContext = React.createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [keepMeSignedIn, setKeepMeSignedIn] = React.useState<boolean>(() =>
    getKeepMeSignedInPreference()
  );

  React.useEffect(() => {
    const auth = getFirebaseAuth();
    if (!auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
      if (currentUser) {
        const health = checkBrowserSessionHealth(currentUser.uid);
        setKeepMeSignedIn(health.keepMeSignedIn);
      }
    });

    return () => unsubscribe();
  }, []);

  // Local browser-side cookie & hashed session ID check every 12 minutes (10-15 min cadence)
  // without hitting the server on every navigation or tick.
  React.useEffect(() => {
    if (!user?.uid) return;
    const intervalId = setInterval(() => {
      const health = checkBrowserSessionHealth(user.uid);
      setKeepMeSignedIn(health.keepMeSignedIn);
      if (!health.valid && !health.keepMeSignedIn) {
        const auth = getFirebaseAuth();
        if (auth) {
          void firebaseSignOut(auth).catch(() => {});
        }
      }
    }, SESSION_CHECK_INTERVAL_MS);
    return () => clearInterval(intervalId);
  }, [user?.uid]);

  const applyPersistence = async (auth: NonNullable<ReturnType<typeof getFirebaseAuth>>, keep: boolean) => {
    try {
      await setPersistence(auth, keep ? browserLocalPersistence : browserSessionPersistence);
    } catch {
      // Ignore persistence fallback in restricted browser modes
    }
  };

  const signUp = React.useCallback(
    async (
      email: string,
      password: string,
      displayName?: string,
      keepSignedIn = keepMeSignedIn
    ): Promise<User> => {
      const auth = getFirebaseAuth();
      if (!auth) throw new Error("Firebase Authentication is not configured.");

      await applyPersistence(auth, keepSignedIn);
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (displayName && cred.user) {
        await updateProfile(cred.user, { displayName });
      }
      saveBrowserSessionCheckpoint({ uid: cred.user.uid, keepMeSignedIn: keepSignedIn });
      setKeepMeSignedIn(keepSignedIn);
      return cred.user;
    },
    [keepMeSignedIn]
  );

  const signIn = React.useCallback(
    async (
      email: string,
      password: string,
      keepSignedIn = keepMeSignedIn
    ): Promise<User> => {
      const auth = getFirebaseAuth();
      if (!auth) throw new Error("Firebase Authentication is not configured.");

      await applyPersistence(auth, keepSignedIn);
      const cred = await signInWithEmailAndPassword(auth, email, password);
      saveBrowserSessionCheckpoint({ uid: cred.user.uid, keepMeSignedIn: keepSignedIn });
      setKeepMeSignedIn(keepSignedIn);
      return cred.user;
    },
    [keepMeSignedIn]
  );

  const signInWithGoogle = React.useCallback(
    async (keepSignedIn = keepMeSignedIn): Promise<User> => {
      const auth = getFirebaseAuth();
      if (!auth) throw new Error("Firebase Authentication is not configured.");

      await applyPersistence(auth, keepSignedIn);
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const cred = await signInWithPopup(auth, provider);
      saveBrowserSessionCheckpoint({ uid: cred.user.uid, keepMeSignedIn: keepSignedIn });
      setKeepMeSignedIn(keepSignedIn);
      return cred.user;
    },
    [keepMeSignedIn]
  );

  const signOut = React.useCallback(async (): Promise<void> => {
    try {
      clearBrowserSessionCheckpoint();
      if (typeof window !== "undefined") {
        window.sessionStorage.setItem("syncshelf_signing_out", "1");
        window.localStorage.removeItem("syncshelf_active_workspace_id");
      }
      const auth = getFirebaseAuth();
      if (auth) {
        await firebaseSignOut(auth);
      }
    } finally {
      setUser(null);
    }
  }, []);

  const value = React.useMemo<AuthContextType>(
    () => ({
      user,
      loading,
      isAuthenticated: Boolean(user),
      keepMeSignedIn,
      signUp,
      signIn,
      signInWithGoogle,
      signOut,
    }),
    [user, loading, keepMeSignedIn, signUp, signIn, signInWithGoogle, signOut]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextType {
  const context = React.useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
