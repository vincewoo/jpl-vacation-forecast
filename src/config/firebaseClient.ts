/**
 * Everything that touches the Firebase SDK lives here. This module is only
 * ever loaded with a dynamic import (see loadFirebase in ./firebase), so the
 * SDK stays out of the main bundle for people who never use cloud sync.
 */
import { initializeApp, FirebaseApp, FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  Auth,
  User,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { getFirestore, Firestore, doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore';

export interface CloudDoc {
  value: unknown;
  updatedAt?: string;
}

export interface FirebaseClient {
  onAuthChange(callback: (user: User | null) => void): () => void;
  signInWithGoogle(): Promise<User>;
  signOut(): Promise<void>;
  readDoc(userId: string, key: string): Promise<CloudDoc | null>;
  writeDoc(userId: string, key: string, data: CloudDoc): Promise<void>;
  watchDoc(
    userId: string,
    key: string,
    onData: (data: CloudDoc) => void,
    onError: (error: unknown) => void
  ): () => void;
}

export const createFirebaseClient = (config: FirebaseOptions): FirebaseClient => {
  const app: FirebaseApp = initializeApp(config);
  const auth: Auth = getAuth(app);
  const db: Firestore = getFirestore(app);
  const ref = (userId: string, key: string) => doc(db, 'users', userId, 'data', key);

  return {
    onAuthChange: (callback) => onAuthStateChanged(auth, callback),
    signInWithGoogle: async () => (await signInWithPopup(auth, new GoogleAuthProvider())).user,
    signOut: () => signOut(auth),
    readDoc: async (userId, key) => {
      const snap = await getDoc(ref(userId, key));
      return snap.exists() ? (snap.data() as CloudDoc) : null;
    },
    writeDoc: (userId, key, data) => setDoc(ref(userId, key), data),
    watchDoc: (userId, key, onData, onError) =>
      onSnapshot(
        ref(userId, key),
        (snap) => {
          if (snap.exists()) onData(snap.data() as CloudDoc);
        },
        onError
      ),
  };
};
