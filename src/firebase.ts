import { deleteApp, getApps, initializeApp, FirebaseApp } from 'firebase/app';
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  setPersistence,
  signOut,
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

/**
 * Creates a supervisor account in Firebase Auth using a temporary Secondary app
 * so the Super Admin remains signed in on the primary app instance.
 */
export async function createSupervisorAuthAccount(
  email: string,
  password: string
): Promise<string> {
  const normalizedEmail = email.trim().toLowerCase();

  // Clean up any stale "Secondary" app if a previous attempt crashed mid-way
  const stale = getApps().find((a) => a.name === 'Secondary');
  if (stale) {
    await deleteApp(stale).catch(() => {});
  }

  const secondaryApp = initializeApp(firebaseConfig, 'Secondary');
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
