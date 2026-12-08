import { deleteApp, getApps, initializeApp, FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  deleteUser,
  getAuth,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  Firestore,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

export const SUPER_ADMIN_EMAIL = 'dkstrmoh@gmail.com';

export const firebaseConfig = {
  apiKey: 'AIzaSyA19yGJK5LCcmmXo29xppD2YIXR-DflDxk',
  authDomain: 'rijal-alfajr-68349.firebaseapp.com',
  projectId: 'rijal-alfajr-68349',
  storageBucket: 'rijal-alfajr-68349.firebasestorage.app',
  messagingSenderId: '983460192724',
  appId: '1:983460192724:web:aeea4c3098b89f585eb641',
};

const existingDefaultApp = getApps().find((a) => a.name === '[DEFAULT]');
export const app: FirebaseApp = existingDefaultApp ?? initializeApp(firebaseConfig);

export const auth = getAuth(app);
setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore if browser restricts persistence
});

function initOfflineFirestore(firebaseApp: FirebaseApp): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // Fallback if Firestore was already initialized or IndexedDB is unavailable
    return getFirestore(firebaseApp);
  }
}

export const db: Firestore = initOfflineFirestore(app);

function createUniqueSecondaryApp(): FirebaseApp {
  return initializeApp(firebaseConfig, `Secondary-${Date.now()}`);
}

/**
 * Creates a supervisor account in Firebase Auth using a temporary Secondary app
 * so the Super Admin remains signed in on the primary app instance.
 */
export async function createSupervisorAuthAccount(
  email: string,
  password: string
): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();
  const secondaryApp = createUniqueSecondaryApp();
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      normalizedEmail,
      password
    );
    return credential.user.uid;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

/**
 * Updates an existing supervisor's password via a temporary Secondary Firebase App
 * without affecting the Super Admin's active session.
 */
export async function updateSupervisorAuthPassword(
  email: string,
  oldPassword: string,
  newPassword: string
): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  const secondaryApp = createUniqueSecondaryApp();
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const credential = await signInWithEmailAndPassword(
      secondaryAuth,
      normalizedEmail,
      oldPassword
    );
    await updatePassword(credential.user, newPassword);
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}

/**
 * Best-effort deletion of a supervisor's Auth account using a temporary Secondary app.
 * Returns true if deleted, false if credentials failed or account was already removed.
 */
export async function deleteSupervisorAuthAccount(
  email: string,
  password: string
): Promise<boolean> {
  const normalizedEmail = email.trim().toLowerCase();
  if (!normalizedEmail || !password) return false;

  const secondaryApp = createUniqueSecondaryApp();
  const secondaryAuth = getAuth(secondaryApp);

  try {
    const credential = await signInWithEmailAndPassword(
      secondaryAuth,
      normalizedEmail,
      password
    );
    await deleteUser(credential.user);
    return true;
  } catch {
    return false;
  } finally {
    await signOut(secondaryAuth).catch(() => {});
    await deleteApp(secondaryApp).catch(() => {});
  }
}
