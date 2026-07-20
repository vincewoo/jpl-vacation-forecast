import { useState, useEffect } from 'react';
import {
  User,
  signInWithPopup,
  GoogleAuthProvider,
  signOut as firebaseSignOut,
  onAuthStateChanged,
} from 'firebase/auth';
import { getFirebaseAuth, isFirebaseConfigured } from '../config/firebase';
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
  'theme',
  'jpl-vacation-calendar-view-mode',
];

/**
 * Hook for managing Firebase authentication and cloud sync
 */
export function useAuth(): UseAuthResult {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFirebaseAvailable] = useState(isFirebaseConfigured());
  const [initialSyncComplete, setInitialSyncComplete] = useState(false);

  // Listen to auth state changes
  useEffect(() => {
    if (!isFirebaseAvailable) {
      setLoading(false);
      return;
    }

    const auth = getFirebaseAuth();
    if (!auth) {
      setLoading(false);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      setLoading(false);

      if (user) {
        // User signed in - enable cloud sync
        storageService.setMode('cloud-sync', user.uid);

        // Pull cloud data first (in case user has data there), then push any
        // keys the cloud doesn't have yet. syncFromCloud reports which keys it
        // found — previously the push only ran when syncFromCloud threw, which
        // it never does for merely-missing keys, so local data was never
        // uploaded on first sign-in.
        try {
          const foundInCloud = await storageService.syncFromCloud(STORAGE_KEYS);
          const missingInCloud = STORAGE_KEYS.filter(key => !foundInCloud.includes(key));
          if (missingInCloud.length > 0) {
            await storageService.syncToCloud(missingInCloud);
          }
        } catch (err) {
          logError('Error during initial cloud sync', err);
        } finally {
          // Mark sync as complete regardless of success/failure
          setInitialSyncComplete(true);
        }
      } else {
        // User signed out - back to localStorage only
        storageService.setMode('localStorage');
        setInitialSyncComplete(true);
      }
    });

    return () => unsubscribe();
  }, [isFirebaseAvailable]);

  /**
   * Sign in with Google popup
   */
  const signInWithGoogle = async () => {
    if (!isFirebaseAvailable) {
      setError('Firebase is not configured. Cloud sync is not available.');
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const auth = getFirebaseAuth();
      if (!auth) {
        throw new Error('Firebase auth not initialized');
      }

      const provider = new GoogleAuthProvider();
      const result = await signInWithPopup(auth, provider);

      // Enable cloud sync
      storageService.setMode('cloud-sync', result.user.uid);

      // Sync existing localStorage data to cloud
      await storageService.syncToCloud(STORAGE_KEYS);

      setUser(result.user);
    } catch (err: any) {
      logError('Sign in error', err);
      setError(err.message || 'Failed to sign in');
      storageService.setMode('localStorage');
    } finally {
      setLoading(false);
    }
  };

  /**
   * Sign out
   */
  const signOut = async () => {
    if (!isFirebaseAvailable) {
      return;
    }

    setError(null);
    setLoading(true);

    try {
      const auth = getFirebaseAuth();
      if (!auth) {
        throw new Error('Firebase auth not initialized');
      }

      await firebaseSignOut(auth);

      // Back to localStorage only
      storageService.setMode('localStorage');

      setUser(null);
    } catch (err: any) {
      logError('Sign out error', err);
      setError(err.message || 'Failed to sign out');
    } finally {
      setLoading(false);
    }
  };

  return {
    user,
    loading,
    error,
    isFirebaseAvailable,
    initialSyncComplete,
    signInWithGoogle,
    signOut,
  };
}
