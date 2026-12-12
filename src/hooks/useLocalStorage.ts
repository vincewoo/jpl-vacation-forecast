import { useState, useEffect, useRef } from 'react';
import { storageService } from '../services/storageService';
import { logError } from '../utils/logger';

/**
 * Custom hook for localStorage persistence with optional cloud sync support
 *
 * This hook now supports hybrid storage:
 * - By default, uses localStorage (same as before)
 * - When user enables cloud sync, automatically syncs to Firebase
 * - Listens for real-time updates from other devices
 * - Validates data integrity when loading from storage or receiving updates
 */
export function useLocalStorage<T>(
  key: string,
  initialValue: T,
  validator?: (data: unknown) => boolean
): [T, (value: T | ((val: T) => T)) => void] {
  // State to store our value
  const [storedValue, setStoredValue] = useState<T>(() => {
    // Register validator immediately so even the first read is protected if going through service
    if (validator) {
      storageService.registerValidator(key, validator);
    }

    try {
      const item = window.localStorage.getItem(key);
      if (item) {
        const parsed = JSON.parse(item);
        if (validator && !validator(parsed)) {
          logError(`Validation failed for ${key} in localStorage`, { value: parsed });
          return initialValue;
        }
        return parsed;
      }
      return initialValue;
    } catch (error) {
      logError(`Error loading ${key} from localStorage`, error);
      return initialValue;
    }
  });

  // Track the latest value in a ref so functional updates always see the most
  // recent value, even when setValue is called from a stale render's closure
  // (e.g. two updates in the same tick, or a cloud-sync update racing a local edit).
  const latestValueRef = useRef(storedValue);

  // Subscribe to storage changes (from Firebase real-time sync)
  useEffect(() => {
    const unsubscribe = storageService.subscribe<T>(key, (newValue) => {
      if (validator && !validator(newValue)) {
        logError(`Validation failed for update to ${key}`, { value: newValue });
        return; // Ignore invalid updates
      }
      latestValueRef.current = newValue;
      setStoredValue(newValue);
    });

    return unsubscribe;
  }, [key, validator]);

  // Return a wrapped version of useState's setter function that
  // persists the new value to storage (localStorage + optional cloud sync)
  const setValue = (value: T | ((val: T) => T)) => {
    try {
      // Allow value to be a function so we have same API as useState
      const valueToStore = value instanceof Function ? value(latestValueRef.current) : value;

      latestValueRef.current = valueToStore;
      setStoredValue(valueToStore);

      // Use storage service which handles both localStorage and cloud sync
      storageService.set(key, valueToStore).catch(error => {
        logError(`Error saving ${key}`, error);
      });
    } catch (error) {
      logError(`Error saving ${key}`, error);
    }
  };

  return [storedValue, setValue];
}
