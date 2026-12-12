import { useEffect, useSyncExternalStore } from 'react';
import type { User } from 'firebase/auth';
import {
  getLoadedFirebase,
  isFirebaseConfigured,
  loadFirebase,
  mayHaveCloudSession,
  setCloudSessionFlag,
} from '../config/firebase';
import { storageService } from '../services/storageService';
import { logError } from '../utils/logger';

export interface UseAuthResult {
  user: User | null;
  loading: boolean;
  error: string | null;
  isFirebaseAvailable: boolean;
  initialSyncComplete: boolean;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const STORAGE_KEYS = [
  'jpl-vacation-user-profile',
  'jpl-vacation-planned-vacations',
  'jpl-vacation-plans',
  'jpl-vacation-placeholders',
  'theme',
  'jpl-vacation-calendar-view-mode',
];

/*
 * Auth state is shared by every component that calls useAuth (header, welcome
 * screen, sync panel, App), so the Firebase listener and the initial cloud sync
 * run once rather than once per component.
 */
interface AuthState {
  user: User | null;
  loading: boolean;
  error: string | null;
  initialSyncComplete: boolean;
}

const firebaseAvailable = isFirebaseConfigured();

let state: AuthState = {
  user: null,
  // Only "loading" at startup if there may be a session to restore
  loading: firebaseAvailable,
  error: null,
  initialSyncComplete: !firebaseAvailable,
};
const subscribers = new Set<() => void>();

const setState = (patch: Partial<AuthState>) => {
  state = { ...state, ...patch };
  subscribers.forEach((notify) => notify());
};

const subscribe = (notify: () => void) => {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
};

// Firebase errors carry a `code` (e.g. "auth/popup-blocked") and a message
const errorCode = (err: unknown): string | undefined =>
  err && typeof err === 'object' && 'code' in err && typeof err.code === 'string' ? err.code : undefined;

const errorMessage = (err: unknown, fallback: string): string =>
  err instanceof Error && err.message ? err.message : fallback;

let authListenerStarted = false;
// While the Google popup is open, the listener's first "signed out" callback
// must not end the loading state (the welcome screen would flash back)
let signInInProgress = false;

/** Load Firebase (if not yet loaded) and start following the auth state. */
const startAuthListener = async (): Promise<boolean> => {
  const client = await loadFirebase();
  if (!client) {
    setState({ loading: false, initialSyncComplete: true });
    return false;
  }
  if (authListenerStarted) return true;
  authListenerStarted = true;

  client.onAuthChange(async (user) => {
    setCloudSessionFlag(!!user);

    if (!user) {
      // Signed out (or never signed in) - back to localStorage only
      storageService.setMode('localStorage');
      setState({ user: null, loading: signInInProgress, initialSyncComplete: true });
      return;
    }

    // Already syncing this user (the listener can fire again on token refresh)
    if (storageService.getMode() === 'cloud-sync') {
      setState({ user, loading: false, initialSyncComplete: true });
      return;
    }

    setState({ user, loading: false, initialSyncComplete: false });
    storageService.setMode('cloud-sync', user.uid);
    // Pull cloud data first (in case the user has data there), then push any
    // keys the cloud doesn't have yet.
    try {
      const foundInCloud = await storageService.syncFromCloud(STORAGE_KEYS);
      const missingInCloud = STORAGE_KEYS.filter((key) => !foundInCloud.includes(key));
      if (missingInCloud.length > 0) {
        await storageService.syncToCloud(missingInCloud);
      }
    } catch (err) {
      logError('Error during initial cloud sync', err);
    } finally {
      setState({ initialSyncComplete: true });
    }
  });
  return true;
};

let startupChecked = false;

/** At startup, only load Firebase if this browser may have a session to restore. */
const checkStartupSession = () => {
  if (startupChecked || !firebaseAvailable) return;
  startupChecked = true;
  void mayHaveCloudSession().then((maybe) => {
    if (maybe) {
      void startAuthListener();
    } else {
      setState({ loading: false, initialSyncComplete: true });
    }
  });
};

const signInWithGoogle = async (): Promise<void> => {
  if (!firebaseAvailable) {
    setState({ error: 'Firebase is not configured. Cloud sync is not available.' });
    return;
  }

  setState({ error: null, loading: true });
  signInInProgress = true;
  try {
    // Usually already loaded by prefetchFirebase when the pointer reached the button
    const client = getLoadedFirebase() ?? (await loadFirebase());
    if (!client) throw new Error('Cloud sync could not be loaded. Check your connection.');

    // Open the popup first, while the click still counts as a user gesture
    const signIn = client.signInWithGoogle();
    // The auth listener sees the new user and runs the initial sync (cloud
    // first, then upload whatever the cloud doesn't have; newest copy wins)
    void startAuthListener();
    await signIn;
    setCloudSessionFlag(true);
  } catch (err) {
    logError('Sign in error', err);
    const message =
      errorCode(err) === 'auth/popup-blocked'
        ? 'Your browser blocked the sign-in window. Please click "Sign in with Google" again.'
        : errorMessage(err, 'Failed to sign in');
    setState({ error: message });
  } finally {
    signInInProgress = false;
    setState({ loading: false });
  }
};

const signOut = async (): Promise<void> => {
  const client = getLoadedFirebase();
  if (!client) return;

  setState({ error: null, loading: true });
  try {
    await client.signOut();
    setCloudSessionFlag(false);
    // Back to localStorage only
    storageService.setMode('localStorage');
    setState({ user: null });
  } catch (err) {
    logError('Sign out error', err);
    setState({ error: errorMessage(err, 'Failed to sign out') });
  } finally {
    setState({ loading: false });
  }
};

/**
 * Hook for Firebase authentication and cloud sync. The Firebase SDK is loaded
 * on demand: at startup only when this browser may have a session to restore,
 * otherwise when the user signs in.
 */
export function useAuth(): UseAuthResult {
  const snapshot = useSyncExternalStore(subscribe, () => state);

  useEffect(checkStartupSession, []);

  return {
    ...snapshot,
    isFirebaseAvailable: firebaseAvailable,
    signInWithGoogle,
    signOut,
  };
}
