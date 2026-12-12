import type { FirebaseClient } from './firebaseClient';
import { logError } from '../utils/logger';

// Firebase configuration using environment variables
// These will be set in .env.local file (not committed to git)
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

/**
 * Check if Firebase is configured (environment variables are set)
 */
export const isFirebaseConfigured = (): boolean => {
  return !!(
    firebaseConfig.apiKey &&
    firebaseConfig.authDomain &&
    firebaseConfig.projectId
  );
};

let clientPromise: Promise<FirebaseClient | null> | null = null;
let loadedClient: FirebaseClient | null = null;

/**
 * Load the Firebase SDK (a separate chunk) and initialize it. Safe to call
 * repeatedly; the SDK is fetched once. Resolves to null when Firebase isn't
 * configured or fails to load.
 */
export const loadFirebase = (): Promise<FirebaseClient | null> => {
  if (!isFirebaseConfigured()) return Promise.resolve(null);
  if (!clientPromise) {
    clientPromise = import('./firebaseClient')
      .then(({ createFirebaseClient }) => {
        loadedClient = createFirebaseClient(firebaseConfig);
        return loadedClient;
      })
      .catch((error) => {
        logError('Failed to load Firebase', error);
        clientPromise = null; // allow a retry
        return null;
      });
  }
  return clientPromise;
};

/** The client if it has already loaded, without waiting. */
export const getLoadedFirebase = (): FirebaseClient | null => loadedClient;

/**
 * Start fetching the SDK ahead of a likely sign-in (e.g. when the pointer
 * reaches a sign-in button), so the Google popup can open straight from the
 * click — browsers block popups opened long after the user's gesture.
 */
export const prefetchFirebase = (): void => {
  void loadFirebase();
};

// Remembers that this browser has a signed-in Firebase session, so the SDK is
// only loaded at startup for people who use cloud sync.
const SESSION_FLAG = 'jpl-vacation-cloud-session';

export const setCloudSessionFlag = (signedIn: boolean): void => {
  try {
    // '0' means "known to be signed out", which also skips the IndexedDB check
    window.localStorage.setItem(SESSION_FLAG, signedIn ? '1' : '0');
  } catch {
    // Storage unavailable: we'll fall back to the IndexedDB check below
  }
};

/**
 * Whether this browser may have a signed-in session to restore. Our flag
 * answers once set; before that (sessions created before the flag existed)
 * we look for Firebase Auth's own IndexedDB database. If the browser can't
 * list databases we assume yes, which just means loading the SDK as before.
 */
export const mayHaveCloudSession = async (): Promise<boolean> => {
  if (!isFirebaseConfigured()) return false;
  try {
    const flag = window.localStorage.getItem(SESSION_FLAG);
    if (flag !== null) return flag === '1';
  } catch {
    // ignore
  }
  if (typeof indexedDB === 'undefined' || typeof indexedDB.databases !== 'function') return true;
  try {
    const dbs = await indexedDB.databases();
    return dbs.some((db) => db.name === 'firebaseLocalStorageDb');
  } catch {
    return true;
  }
};
