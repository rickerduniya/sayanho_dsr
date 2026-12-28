import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
    User,
    onAuthStateChanged,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    signInWithPopup,
    sendPasswordResetEmail,
    updateProfile,
    signOut,
} from 'firebase/auth';
import { FirebaseError } from 'firebase/app';
import { auth, googleProvider, isFirebaseConfigured } from '../config/firebase';
import { detectionWake } from '../services/detectionWakeService';
import { syncUserProfile } from '../services/CloudProjectService';

export interface AuthUser {
    id: string;
    email: string;
    displayName: string;
    photoURL?: string | null;
    emailVerified?: boolean;
    providerIds?: string[];
}

interface AuthContextValue {
    user: AuthUser | null;
    isLoading: boolean;
    isConfigured: boolean;
    login: (email: string, password: string) => Promise<void>;
    register: (displayName: string, email: string, password: string) => Promise<void>;
    loginWithGoogle: () => Promise<void>;
    sendPasswordReset: (email: string) => Promise<void>;
    logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function mapFirebaseUser(firebaseUser: User): AuthUser {
    const email = firebaseUser.email || '';
    const fallbackName = email.includes('@') ? email.split('@')[0] : 'Engineer';
    return {
        id: firebaseUser.uid,
        email,
        displayName: firebaseUser.displayName?.trim() || fallbackName,
        photoURL: firebaseUser.photoURL,
        emailVerified: firebaseUser.emailVerified,
        providerIds: firebaseUser.providerData.map(p => p.providerId),
    };
}

function getFirebaseAuthErrorMessage(error: unknown, fallback: string): string {
    if (error instanceof FirebaseError) {
        switch (error.code) {
            case 'auth/invalid-credential':
            case 'auth/wrong-password':
            case 'auth/user-not-found':
                return 'Invalid email or password.';
            case 'auth/invalid-email':
                return 'Enter a valid email address.';
            case 'auth/email-already-in-use':
                return 'An account with this email already exists. Try signing in or resetting your password.';
            case 'auth/weak-password':
                return 'Password is too weak. Use at least 8 characters.';
            case 'auth/too-many-requests':
                return 'Too many attempts. Please wait a few minutes and try again.';
            case 'auth/popup-closed-by-user':
                return 'Google sign-in was cancelled.';
            case 'auth/cancelled-popup-request':
                return 'Sign-in popup was interrupted. Please try again.';
            case 'auth/popup-blocked':
                return 'Sign-in popup was blocked by your browser. Allow popups for this site and try again.';
            case 'auth/unauthorized-domain':
                return 'This domain is not authorized in Firebase Authentication settings yet.';
            case 'auth/account-exists-with-different-credential':
                return 'An account already exists with this email using a different sign-in method.';
            case 'auth/operation-not-allowed':
                return 'This sign-in method is not enabled in Firebase Authentication yet.';
            case 'auth/network-request-failed':
                return 'Network error while contacting authentication service. Check your connection.';
            case 'auth/user-disabled':
                return 'This account has been disabled.';
            default:
                return fallback;
        }
    }
    if (error instanceof Error && error.message) {
        return error.message;
    }
    return fallback;
}

function ensureConfigured() {
    if (!isFirebaseConfigured || !auth) {
        throw new Error(
            'Firebase is not configured. Copy Sayanho.Frontend/.env.example to .env.local and fill in your VITE_FIREBASE_* keys.'
        );
    }
    return auth;
}

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
    const [user, setUser] = useState<AuthUser | null>(null);
    const [isLoading, setIsLoading] = useState(isFirebaseConfigured);

    useEffect(() => {
        if (!isFirebaseConfigured || !auth) {
            setIsLoading(false);
            return;
        }

        const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
            if (firebaseUser) {
                setUser(mapFirebaseUser(firebaseUser));
                // Keep profile metadata fresh in Firestore (non-blocking so UI renders immediately).
                void syncUserProfile(firebaseUser).catch((err) => {
                    console.warn('[Auth] Failed to sync user profile to Firestore:', err);
                });
                // Pre-warm the HF room-detection Space while the user opens a drawing.
                void detectionWake.start();
            } else {
                setUser(null);
            }
            setIsLoading(false);
        });

        return () => unsubscribe();
    }, []);

    const login = useCallback(async (email: string, password: string) => {
        const firebaseAuth = ensureConfigured();
        try {
            const credential = await signInWithEmailAndPassword(firebaseAuth, email.trim(), password);
            setUser(mapFirebaseUser(credential.user));
        } catch (error) {
            throw new Error(getFirebaseAuthErrorMessage(error, 'Unable to sign in.'));
        }
    }, []);

    const register = useCallback(async (displayName: string, email: string, password: string) => {
        const firebaseAuth = ensureConfigured();
        const trimmedName = displayName.trim().slice(0, 80);
        try {
            const credential = await createUserWithEmailAndPassword(firebaseAuth, email.trim(), password);
            if (trimmedName) {
                await updateProfile(credential.user, { displayName: trimmedName });
            }
            setUser(mapFirebaseUser(credential.user));
            void syncUserProfile(credential.user).catch((err) => {
                console.warn('[Auth] Failed to sync new user profile:', err);
            });
        } catch (error) {
            throw new Error(getFirebaseAuthErrorMessage(error, 'Unable to create your account.'));
        }
    }, []);

    const loginWithGoogle = useCallback(async () => {
        const firebaseAuth = ensureConfigured();
        if (!googleProvider) {
            throw new Error('Google Sign-In provider is not initialized.');
        }
        try {
            const credential = await signInWithPopup(firebaseAuth, googleProvider);
            setUser(mapFirebaseUser(credential.user));
            void syncUserProfile(credential.user).catch((err) => {
                console.warn('[Auth] Failed to sync Google user profile:', err);
            });
        } catch (error) {
            throw new Error(getFirebaseAuthErrorMessage(error, 'Unable to sign in with Google.'));
        }
    }, []);

    const sendPasswordReset = useCallback(async (email: string) => {
        const firebaseAuth = ensureConfigured();
        const normalizedEmail = email.trim();
        if (!normalizedEmail || !normalizedEmail.includes('@')) {
            throw new Error('Enter a valid email address.');
        }
        try {
            await sendPasswordResetEmail(firebaseAuth, normalizedEmail);
        } catch (error) {
            throw new Error(getFirebaseAuthErrorMessage(error, 'Unable to send password reset email.'));
        }
    }, []);

    const logout = useCallback(async () => {
        if (!auth) {
            setUser(null);
            return;
        }
        try {
            await signOut(auth);
        } finally {
            setUser(null);
        }
    }, []);

    const value = useMemo(
        () => ({
            user,
            isLoading,
            isConfigured: isFirebaseConfigured,
            login,
            register,
            loginWithGoogle,
            sendPasswordReset,
            logout,
        }),
        [user, isLoading, login, register, loginWithGoogle, sendPasswordReset, logout]
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error('useAuth must be used within AuthProvider.');
    }
    return context;
};
