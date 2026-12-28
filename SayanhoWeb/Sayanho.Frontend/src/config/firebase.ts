import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
    getAuth,
    Auth,
    GoogleAuthProvider,
    setPersistence,
    browserLocalPersistence,
} from 'firebase/auth';
import { getFirestore, Firestore } from 'firebase/firestore';

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
    appId: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
};

const isPlaceholder = (value: string): boolean =>
    !value || value.startsWith('your-') || value.includes('REPLACE_ME');

export const isFirebaseConfigured = Boolean(
    !isPlaceholder(firebaseConfig.apiKey) &&
    !isPlaceholder(firebaseConfig.authDomain) &&
    !isPlaceholder(firebaseConfig.projectId) &&
    !isPlaceholder(firebaseConfig.appId)
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let googleProvider: GoogleAuthProvider | null = null;

if (isFirebaseConfigured) {
    app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });

    // Persist session across tab closes and reloads.
    void setPersistence(auth, browserLocalPersistence).catch((err) => {
        console.warn('[Firebase] Failed to set local persistence:', err);
    });
} else {
    console.warn(
        '[Firebase] Missing VITE_FIREBASE_* environment variables. Copy .env.example to .env.local and add your Firebase web app config.'
    );
}

export { app, auth, db, googleProvider };

/**
 * Returns a fresh Firebase ID token for authenticating backend API calls.
 * The Firebase SDK automatically refreshes expired tokens when needed.
 */
export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
    if (!auth?.currentUser) return null;
    try {
        return await auth.currentUser.getIdToken(forceRefresh);
    } catch (error) {
        console.warn('[Firebase] Failed to acquire ID token:', error);
        return null;
    }
}
