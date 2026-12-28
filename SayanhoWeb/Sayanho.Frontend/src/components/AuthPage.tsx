import { FormEvent, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import './AuthPage.css';

type AuthMode = 'login' | 'register' | 'reset';

const RESEND_COOLDOWN_SECONDS = 60;

const GoogleIcon = () => (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
        <path
            fill="#4285F4"
            d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
        />
        <path
            fill="#34A853"
            d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
        />
        <path
            fill="#FBBC05"
            d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
        />
        <path
            fill="#EA4335"
            d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
        />
    </svg>
);

const AuthPage = () => {
    const { login, register, loginWithGoogle, sendPasswordReset, isConfigured } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const initialMode: AuthMode =
        location.state?.mode === 'register'
            ? 'register'
            : location.state?.mode === 'reset'
                ? 'reset'
                : 'login';

    const [mode, setMode] = useState<AuthMode>(initialMode);
    const [displayName, setDisplayName] = useState('');
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isGoogleSubmitting, setIsGoogleSubmitting] = useState(false);
    const [resetSent, setResetSent] = useState(false);
    const [cooldown, setCooldown] = useState(0);

    useEffect(() => {
        if (cooldown <= 0) return;
        const timer = window.setInterval(() => {
            setCooldown(prev => (prev <= 1 ? 0 : prev - 1));
        }, 1000);
        return () => window.clearInterval(timer);
    }, [cooldown]);

    const switchMode = (nextMode: AuthMode) => {
        setMode(nextMode);
        setError(null);
        setNotice(null);
        if (nextMode !== 'reset') {
            setResetSent(false);
        }
    };

    const handleSubmit = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        setNotice(null);

        if (mode === 'reset') {
            if (cooldown > 0) return;
            setIsSubmitting(true);
            try {
                await sendPasswordReset(email);
                setResetSent(true);
                setCooldown(RESEND_COOLDOWN_SECONDS);
                setNotice(
                    `If an account exists for ${email.trim()}, we've sent a password reset link. Check your inbox and spam folder.`
                );
            } catch (resetError) {
                setError(resetError instanceof Error ? resetError.message : 'Unable to send reset link.');
            } finally {
                setIsSubmitting(false);
            }
            return;
        }

        setIsSubmitting(true);
        try {
            if (mode === 'register') {
                await register(displayName, email, password);
            } else {
                await login(email, password);
            }
            navigate('/design', { replace: true });
        } catch (submissionError) {
            setError(submissionError instanceof Error ? submissionError.message : 'Unable to sign in.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const handleGoogleSignIn = async () => {
        setError(null);
        setNotice(null);
        setIsGoogleSubmitting(true);
        try {
            await loginWithGoogle();
            navigate('/design', { replace: true });
        } catch (googleError) {
            setError(googleError instanceof Error ? googleError.message : 'Unable to sign in with Google.');
        } finally {
            setIsGoogleSubmitting(false);
        }
    };

    const title =
        mode === 'register'
            ? 'Create your workspace'
            : mode === 'reset'
                ? 'Reset your password'
                : 'Welcome back';

    const subtitle =
        mode === 'register'
            ? 'Keep up to 5 cloud projects private and synced across devices.'
            : mode === 'reset'
                ? 'Enter your email address and we will send you a link to choose a new password.'
                : 'Sign in to access your private cloud projects.';

    const busy = isSubmitting || isGoogleSubmitting;

    return (
        <main className="auth-page">
            <section className="auth-card" aria-labelledby="auth-title">
                <Link className="auth-brand" to="/">⚡ Sayanho</Link>
                <h1 id="auth-title">{title}</h1>
                <p>{subtitle}</p>

                {!isConfigured && (
                    <p className="auth-error" role="alert">
                        Firebase is not configured yet. Add your <code>VITE_FIREBASE_*</code> keys in{' '}
                        <code>Sayanho.Frontend/.env.local</code> (see <code>.env.example</code>).
                    </p>
                )}

                {mode !== 'reset' && (
                    <>
                        <button
                            type="button"
                            className="auth-google-btn"
                            onClick={handleGoogleSignIn}
                            disabled={busy || !isConfigured}
                        >
                            <GoogleIcon />
                            <span>{isGoogleSubmitting ? 'Connecting to Google…' : 'Continue with Google'}</span>
                        </button>

                        <div className="auth-divider" aria-hidden="true">
                            <span>or</span>
                        </div>
                    </>
                )}

                <form onSubmit={handleSubmit}>
                    {mode === 'register' && (
                        <label>
                            Name
                            <input
                                value={displayName}
                                onChange={event => setDisplayName(event.target.value)}
                                autoComplete="name"
                                maxLength={80}
                                required
                            />
                        </label>
                    )}

                    <label>
                        Email
                        <input
                            type="email"
                            value={email}
                            onChange={event => setEmail(event.target.value)}
                            autoComplete="email"
                            required
                        />
                    </label>

                    {mode !== 'reset' && (
                        <label>
                            <div className="auth-label-row">
                                <span>Password</span>
                                {mode === 'login' && (
                                    <button
                                        type="button"
                                        className="auth-inline-link"
                                        onClick={() => switchMode('reset')}
                                    >
                                        Forgot password?
                                    </button>
                                )}
                            </div>
                            <input
                                type="password"
                                value={password}
                                onChange={event => setPassword(event.target.value)}
                                autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                                minLength={mode === 'register' ? 8 : undefined}
                                required
                            />
                        </label>
                    )}

                    {mode === 'register' && (
                        <span className="auth-hint">Use at least 8 characters.</span>
                    )}

                    {mode === 'reset' && (
                        <span className="auth-hint">
                            Signed up with Google? Use <strong>Continue with Google</strong> on the sign-in screen instead.
                        </span>
                    )}

                    {notice && <p className="auth-success" role="status">{notice}</p>}
                    {error && <p className="auth-error" role="alert">{error}</p>}

                    <button
                        type="submit"
                        disabled={busy || !isConfigured || (mode === 'reset' && cooldown > 0)}
                    >
                        {mode === 'reset'
                            ? isSubmitting
                                ? 'Sending link…'
                                : resetSent
                                    ? cooldown > 0
                                        ? `Resend link (${cooldown}s)`
                                        : 'Resend reset link'
                                    : 'Send reset link'
                            : isSubmitting
                                ? 'Please wait…'
                                : mode === 'register'
                                    ? 'Create account'
                                    : 'Sign in'}
                    </button>
                </form>

                {mode === 'login' && (
                    <button className="auth-switch" type="button" onClick={() => switchMode('register')}>
                        New to Sayanho? Create an account
                    </button>
                )}

                {mode === 'register' && (
                    <button className="auth-switch" type="button" onClick={() => switchMode('login')}>
                        Already have an account? Sign in
                    </button>
                )}

                {mode === 'reset' && (
                    <button className="auth-switch" type="button" onClick={() => switchMode('login')}>
                        Back to sign in
                    </button>
                )}
            </section>
        </main>
    );
};

export default AuthPage;
