import { getApp, getApps, initializeApp } from "firebase/app";
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
  type User,
} from "firebase/auth";
import {
  getDoc,
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env["VITE_FIREBASE_API_KEY"],
  authDomain: import.meta.env["VITE_FIREBASE_AUTH_DOMAIN"],
  projectId: import.meta.env["VITE_FIREBASE_PROJECT_ID"],
  storageBucket:
    import.meta.env["VITE_FIREBASE_STORAGE_BUCKET"] ||
    `${import.meta.env["VITE_FIREBASE_PROJECT_ID"]}.firebasestorage.app`,
  appId: import.meta.env["VITE_FIREBASE_APP_ID"],
};

const missingFirebaseConfig = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => key);

if (missingFirebaseConfig.length) {
  throw new Error(`Missing Firebase configuration: ${missingFirebaseConfig.join(", ")}`);
}

const firebaseApp = getApps().some((app) => app.name === "[DEFAULT]")
  ? getApp()
  : initializeApp(firebaseConfig);

let authInstance: Auth | null = null;
let firestoreInstance: Firestore | null = null;

export function getFirebaseAuth() {
  if (typeof window === "undefined") {
    throw new Error("Firebase Authentication is only available in the browser.");
  }
  if (!authInstance) {
    try {
      authInstance = initializeAuth(firebaseApp, {
        persistence: [
          indexedDBLocalPersistence,
          browserLocalPersistence,
          browserSessionPersistence,
          inMemoryPersistence,
        ],
        popupRedirectResolver: browserPopupRedirectResolver,
      });
    } catch {
      authInstance = getAuth(firebaseApp);
    }
  }
  return authInstance;
}

export function getFirebaseFirestore() {
  if (!firestoreInstance) {
    if (typeof window !== "undefined") {
      try {
        firestoreInstance = initializeFirestore(firebaseApp, {
          localCache: memoryLocalCache(),
        });
      } catch {
        firestoreInstance = getFirestore(firebaseApp);
      }
    } else {
      firestoreInstance = getFirestore(firebaseApp);
    }
  }
  return firestoreInstance;
}

/**
 * Reads a user-scoped document and retries once after refreshing the ID token if
 * Firestore briefly rejects with permission-denied right after sign-in/account switch.
 */
export async function getDocWithFreshAuth<T = DocumentData>(
  ref: DocumentReference<T>,
  expectedUid?: string,
) {
  try {
    return await getDoc(ref);
  } catch (err) {
    const code = err && typeof err === "object" && "code" in err ? String((err as { code?: unknown }).code) : "";
    const msg = err instanceof Error ? err.message : "";
    if ((code !== "permission-denied" && !/permission/i.test(msg)) || typeof window === "undefined") {
      throw err;
    }
    const current = getFirebaseAuth().currentUser;
    if (!current || (expectedUid && current.uid !== expectedUid)) throw err;
    await current.getIdToken(true);
    await new Promise((resolve) => setTimeout(resolve, 150));
    return await getDoc(ref);
  }
}

export async function getFirebaseUser(): Promise<User | null> {
  const auth = getFirebaseAuth();
  await auth.authStateReady();
  return auth.currentUser;
}

export async function getFirebaseIdToken() {
  const user = await getFirebaseUser();
  return user ? user.getIdToken() : null;
}
