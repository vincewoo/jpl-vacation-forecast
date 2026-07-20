import { doc, setDoc, getDoc, onSnapshot, Unsubscribe } from 'firebase/firestore';
import { getFirebaseDb } from '../config/firebase';
import { logError } from '../utils/logger';

export type StorageMode = 'localStorage' | 'cloud-sync';

export interface StorageListener<T> {
  (value: T): void;
}

/**
 * Unified storage service that handles both localStorage and Firebase sync
 */
export class StorageService {
  private mode: StorageMode = 'localStorage';
  private userId: string | null = null;
  private listeners: Map<string, Set<StorageListener<any>>> = new Map();
  private unsubscribers: Map<string, Unsubscribe> = new Map();
  private validators: Map<string, (data: any) => boolean> = new Map();

  /**
   * Register a validator for a specific key to ensure data integrity
   */
  registerValidator(key: string, validator: (data: any) => boolean) {
    this.validators.set(key, validator);
  }

  /**
   * Get current storage mode
   */
  getMode(): StorageMode {
    return this.mode;
  }

  /**
   * Set storage mode and user ID for cloud sync
   */
  setMode(mode: StorageMode, userId?: string) {
    const wasCloudSync = this.mode === 'cloud-sync';
    this.mode = mode;
    this.userId = userId || null;

    // If switching away from cloud sync, clean up listeners
    if (wasCloudSync && mode === 'localStorage') {
      this.cleanupFirebaseListeners();
    }

    // If switching TO cloud sync, attach Firebase listeners for every key that
    // already has local subscribers. Without this, components that mounted
    // before sign-in (the normal case) never receive real-time updates from
    // other devices until a full page reload.
    if (mode === 'cloud-sync' && this.userId) {
      this.listeners.forEach((_, key) => {
        if (!this.unsubscribers.has(key)) {
          this.setupFirebaseListener(key);
        }
      });
    }
  }

  /**
   * Timestamp bookkeeping for last-writer-wins sync decisions.
   * Stored alongside each key in localStorage.
   */
  private timestampKey(key: string): string {
    return `${key}::updatedAt`;
  }

  private getLocalTimestamp(key: string): string | null {
    try {
      return window.localStorage.getItem(this.timestampKey(key));
    } catch {
      return null;
    }
  }

  /**
   * Read value from storage
   */
  async get<T>(key: string, defaultValue: T): Promise<T> {
    const validator = this.validators.get(key);

    // Always try localStorage first
    try {
      const localItem = window.localStorage.getItem(key);
      if (localItem) {
        const parsed = JSON.parse(localItem);
        if (validator && !validator(parsed)) {
          logError(`Validation failed for ${key} from localStorage`, { value: parsed });
          return defaultValue;
        }
        return parsed;
      }
    } catch (error) {
      logError(`Error reading ${key} from localStorage`, error);
    }

    // If in cloud sync mode and have userId, try Firebase
    if (this.mode === 'cloud-sync' && this.userId) {
      try {
        const db = getFirebaseDb();
        if (db) {
          const docRef = doc(db, 'users', this.userId, 'data', key);
          const docSnap = await getDoc(docRef);
          if (docSnap.exists()) {
            const value = docSnap.data().value;
            if (validator && !validator(value)) {
              logError(`Validation failed for ${key} from Firebase`, { value });
              return defaultValue;
            }
            return value as T;
          }
        }
      } catch (error) {
        logError(`Error reading ${key} from Firebase`, error);
      }
    }

    return defaultValue;
  }

  /**
   * Write value to storage
   */
  async set<T>(key: string, value: T): Promise<void> {
    const updatedAt = new Date().toISOString();

    // Always write to localStorage first (offline fallback)
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      window.localStorage.setItem(this.timestampKey(key), updatedAt);
    } catch (error) {
      logError(`Error writing ${key} to localStorage`, error);
    }

    // If in cloud sync mode, also write to Firebase
    if (this.mode === 'cloud-sync' && this.userId) {
      try {
        const db = getFirebaseDb();
        if (db) {
          const docRef = doc(db, 'users', this.userId, 'data', key);
          await setDoc(docRef, {
            value,
            updatedAt,
          });
        }
      } catch (error) {
        logError(`Error writing ${key} to Firebase`, error);
        // Don't throw - localStorage write succeeded
      }
    }

    // Notify listeners
    this.notifyListeners(key, value);
  }

  /**
   * Subscribe to changes for a specific key
   * In cloud sync mode, this listens to Firebase real-time updates
   */
  subscribe<T>(key: string, listener: StorageListener<T>): () => void {
    // Add listener to local registry
    if (!this.listeners.has(key)) {
      this.listeners.set(key, new Set());
    }
    this.listeners.get(key)!.add(listener);

    // If in cloud sync mode, set up Firebase listener
    if (this.mode === 'cloud-sync' && this.userId && !this.unsubscribers.has(key)) {
      this.setupFirebaseListener(key);
    }

    // Return unsubscribe function
    return () => {
      const keyListeners = this.listeners.get(key);
      if (keyListeners) {
        keyListeners.delete(listener);
        if (keyListeners.size === 0) {
          this.listeners.delete(key);
          // Clean up Firebase listener if no more local listeners
          const unsubscribe = this.unsubscribers.get(key);
          if (unsubscribe) {
            unsubscribe();
            this.unsubscribers.delete(key);
          }
        }
      }
    };
  }

  /**
   * Sync localStorage data to Firebase
   * Used when enabling cloud sync for the first time
   */
  async syncToCloud(keys: string[]): Promise<void> {
    if (this.mode !== 'cloud-sync' || !this.userId) {
      throw new Error('Cloud sync not enabled');
    }

    const db = getFirebaseDb();
    if (!db) {
      throw new Error('Firebase not configured');
    }

    for (const key of keys) {
      try {
        const localItem = window.localStorage.getItem(key);
        if (localItem) {
          const value = JSON.parse(localItem);

          // Validate
          const validator = this.validators.get(key);
          if (validator && !validator(value)) {
            logError(`Validation failed for ${key} during sync to cloud`, { value });
            continue;
          }

          const updatedAt = new Date().toISOString();
          const docRef = doc(db, 'users', this.userId, 'data', key);
          await setDoc(docRef, {
            value,
            updatedAt,
          });
          window.localStorage.setItem(this.timestampKey(key), updatedAt);
        }
      } catch (error) {
        logError(`Error syncing ${key} to Firebase`, error);
      }
    }
  }

  /**
   * Load data from Firebase to localStorage
   * Used when signing in on a new device
   *
   * Last-writer-wins: if the local copy of a key has a newer timestamp than the
   * cloud copy (e.g. the user made edits before signing in), the local copy is
   * kept and pushed to the cloud instead of being overwritten with stale data.
   *
   * @returns The keys that exist in the cloud. Callers can push the remaining
   *          keys up with syncToCloud.
   */
  async syncFromCloud(keys: string[]): Promise<string[]> {
    if (this.mode !== 'cloud-sync' || !this.userId) {
      throw new Error('Cloud sync not enabled');
    }

    const db = getFirebaseDb();
    if (!db) {
      throw new Error('Firebase not configured');
    }

    const foundInCloud: string[] = [];

    for (const key of keys) {
      try {
        const docRef = doc(db, 'users', this.userId, 'data', key);
        const docSnap = await getDoc(docRef);
        if (docSnap.exists()) {
          foundInCloud.push(key);
          const data = docSnap.data();
          const value = data.value;
          const cloudUpdatedAt: string | undefined = data.updatedAt;

          // Validate
          const validator = this.validators.get(key);
          if (validator && !validator(value)) {
            logError(`Validation failed for ${key} during initial sync`, { value });
            continue;
          }

          // Keep the newer copy. ISO-8601 timestamps compare correctly as strings.
          const localUpdatedAt = this.getLocalTimestamp(key);
          if (localUpdatedAt && cloudUpdatedAt && localUpdatedAt > cloudUpdatedAt) {
            const localItem = window.localStorage.getItem(key);
            if (localItem !== null) {
              await this.set(key, JSON.parse(localItem));
              continue;
            }
          }

          window.localStorage.setItem(key, JSON.stringify(value));
          if (cloudUpdatedAt) {
            window.localStorage.setItem(this.timestampKey(key), cloudUpdatedAt);
          }
          this.notifyListeners(key, value);
        }
      } catch (error) {
        logError(`Error loading ${key} from Firebase`, error);
      }
    }

    return foundInCloud;
  }

  /**
   * Set up real-time Firebase listener for a key
   */
  private setupFirebaseListener(key: string) {
    if (!this.userId) return;

    const db = getFirebaseDb();
    if (!db) return;

    try {
      const docRef = doc(db, 'users', this.userId, 'data', key);
      const unsubscribe = onSnapshot(docRef, (snapshot) => {
        if (snapshot.exists()) {
          const data = snapshot.data();
          const value = data.value;

          // Validate if validator exists
          const validator = this.validators.get(key);
          if (validator && !validator(value)) {
            logError(`Validation failed for incoming cloud sync data for ${key}`, { value });
            return;
          }

          // Update localStorage (and keep the timestamp bookkeeping in sync)
          window.localStorage.setItem(key, JSON.stringify(value));
          if (data.updatedAt) {
            window.localStorage.setItem(this.timestampKey(key), data.updatedAt);
          }

          // Notify listeners
          this.notifyListeners(key, value);
        }
      }, (error) => {
        logError(`Firebase listener error for ${key}`, error);
      });

      this.unsubscribers.set(key, unsubscribe);
    } catch (error) {
      logError(`Error setting up Firebase listener for ${key}`, error);
    }
  }

  /**
   * Notify all listeners for a key
   */
  private notifyListeners<T>(key: string, value: T) {
    const keyListeners = this.listeners.get(key);
    if (keyListeners) {
      keyListeners.forEach(listener => {
        try {
          listener(value);
        } catch (error) {
          logError('Error in storage listener', error);
        }
      });
    }
  }

  /**
   * Clean up all Firebase listeners
   */
  private cleanupFirebaseListeners() {
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.unsubscribers.clear();
  }
}

// Singleton instance
export const storageService = new StorageService();
