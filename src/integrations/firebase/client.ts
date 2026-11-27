import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, type Auth, type User } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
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

export function getFirebaseAuth() {
  if (typeof window === "undefined") {
    throw new Error("Firebase Authentication is only available in the browser.");
  }
  authInstance ??= getAuth(firebaseApp);
  return authInstance;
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
