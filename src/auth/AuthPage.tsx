import { useEffect, useId, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { startTheme, subscribeTheme, theme, toggleTheme } from '../../components/story/theme';
import { signInWithApple, signInWithEmail, signInWithGoogle, signUpWithEmail, type AuthResult } from './tosl';

/**
 * TOSL ID: create an account (or sign in) once, use it on every TOS Labs product.
 * Provider calls live in ./tosl.ts; until a backend is connected they return a
 * friendly "not open yet" notice.
 */

type Mode = 'create' | 'signin';
type Busy = null | 'google' | 'apple' | 'email';

const Shard = ({ className = '' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <polygon points="6 3 18 3 22 9 12 22 2 9" />
  </svg>
);

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const AppleMark = () => (
  <svg viewBox="0 0 17 20" className="size-[17px] -translate-y-px" fill="currentColor" aria-hidden>
    <path d="M14.06 10.62c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.21 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.66-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.32-.89-2.34-3.53zM11.86 4.15c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.7-.93 2.7.98.08 1.98-.5 2.59-1.24z" />
  </svg>
);

function useNight() {
  return useSyncExternalStore(subscribeTheme, () => theme.isNight);
}

function Field({ label, error, children, hint }: { label: string; error?: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block font-tight text-[13.5px] font-medium text-[var(--ink)]">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="mt-1.5 font-tight text-[12.5px] text-[#c4462f] in-data-[theme=night]:text-[#ff8a70]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 font-tight text-[12.5px] text-[var(--muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

const inputCls =
  'h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--field)] px-3.5 font-tight text-[15px] text-[var(--ink)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--ink)] aria-[invalid=true]:border-[#c4462f]';

const providerCls =
  'flex h-11 cursor-pointer items-center justify-center gap-3 rounded-lg border border-[var(--line)] bg-[var(--field)] font-tight text-[15px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--ink)] disabled:cursor-wait disabled:opacity-60';

export default function AuthPage() {
  const night = useNight();
  const [mode, setMode] = useState<Mode>(() => (new URLSearchParams(location.search).get('mode') === 'signin' ? 'signin' : 'create'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<AuthResult | null>(null);

  useEffect(() => {
    startTheme();
    document.title = mode === 'create' ? 'Create your TOSL ID · TOS Labs' : 'Sign in · TOSL ID';
  }, [mode]);
  useEffect(() => () => void (document.title = 'TOS Labs'), []);

  const errors = {
    name: mode === 'create' && name.trim().length < 2 ? 'Tell us your name.' : undefined,
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim()) ? 'Enter a valid email address.' : undefined,
    password:
      mode === 'create'
        ? password.length < 8
          ? 'Use at least 8 characters.'
          : !/[A-Za-z]/.test(password) || !/\d/.test(password)
            ? 'Mix letters and numbers.'
            : undefined
        : password.length === 0
          ? 'Enter your password.'
          : undefined,
  };
  const valid = !errors.name && !errors.email && !errors.password;

  const run = async (kind: Exclude<Busy, null>, fn: () => Promise<AuthResult>) => {
    setBusy(kind);
    setNotice(null);
    try {
      setNotice(await fn());
    } catch {
      setNotice({ ok: false, reason: 'error', message: 'Something went wrong. Please try again.' });
    } finally {
      setBusy(null);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!valid) return;
    run('email', () => (mode === 'create' ? signUpWithEmail({ name: name.trim(), email: email.trim(), password }) : signInWithEmail({ email: email.trim(), password })));
  };

  const switchMode = (m: Mode) => {
    setMode(m);
    setTouched(false);
    setNotice(null);
  };

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--bg)] text-[var(--ink)] [--bg:#f4f3ef] [--field:#ffffff] [--ink:#16171a] [--line:rgba(22,23,26,0.16)] [--muted:rgba(22,23,26,0.56)] in-data-[theme=night]:[--bg:#0e0f12] in-data-[theme=night]:[--field:#16171b] in-data-[theme=night]:[--ink:#f1ece3] in-data-[theme=night]:[--line:rgba(241,236,227,0.16)] in-data-[theme=night]:[--muted:rgba(241,236,227,0.56)]">
      {/* top bar */}
      <header className="flex h-16 items-center justify-between px-5 ipad:px-10">
        <a href="/" className="flex items-center gap-2 font-sans text-[16px] font-semibold tracking-tight">
          <Shard className="size-4" />
          TOS Labs
        </a>
        <div className="flex items-center gap-4">
          <a href="/" className="font-tight text-[14px] text-[var(--muted)] transition-colors hover:text-[var(--ink)]">
            Back to site
          </a>
          <button
            onClick={toggleTheme}
            aria-label={night ? 'Switch to day' : 'Switch to night'}
            className="grid size-9 cursor-pointer place-items-center rounded-full border border-[var(--line)] transition-colors hover:border-[var(--ink)]"
          >
            {night ? (
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={1.6} aria-hidden>
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
              </svg>
            )}
          </button>
        </div>
      </header>

      <main className="flex flex-1 justify-center px-5 pt-8 pb-14 ipad:items-center ipad:pt-0">
        <div className="w-full max-w-[400px]">
          <p className="font-mono text-[11px] uppercase tracking-[0.22em] text-[var(--muted)]">TOSL ID</p>
          <h1 className="mt-2 font-instrument-serif text-[40px] leading-[1.05] tracking-[-0.5px]">
            {mode === 'create' ? 'Create your account' : 'Sign in'}
          </h1>
          <p className="mt-2 font-tight text-[15px] leading-relaxed text-[var(--muted)]">
            {mode === 'create' ? 'One TOSL ID works on every product TOS Labs makes.' : 'Use your TOSL ID to continue.'}
          </p>

          <div className="mt-8 grid gap-2.5">
            <button onClick={() => run('google', signInWithGoogle)} disabled={busy !== null} className={providerCls}>
              {busy === 'google' ? <Spinner /> : <GoogleMark />}
              Continue with Google
            </button>
            <button onClick={() => run('apple', signInWithApple)} disabled={busy !== null} className={providerCls}>
              {busy === 'apple' ? <Spinner /> : <AppleMark />}
              Continue with Apple
            </button>
          </div>

          <div className="my-6 flex items-center gap-3 font-tight text-[13px] text-[var(--muted)]">
            <span className="h-px flex-1 bg-[var(--line)]" />
            or
            <span className="h-px flex-1 bg-[var(--line)]" />
          </div>

          <form noValidate onSubmit={submit} className="grid gap-4">
            {mode === 'create' && (
              <Field label="Full name" error={touched ? errors.name : undefined}>
                {(id) => <input id={id} className={inputCls} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={touched && !!errors.name} />}
              </Field>
            )}
            <Field label="Email" error={touched ? errors.email : undefined}>
              {(id) => (
                <input id={id} type="email" inputMode="email" className={inputCls} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={touched && !!errors.email} />
              )}
            </Field>
            <Field label="Password" error={touched ? errors.password : undefined} hint={mode === 'create' ? 'At least 8 characters, with letters and numbers.' : undefined}>
              {(id) => (
                <div className="relative">
                  <input
                    id={id}
                    type={show ? 'text' : 'password'}
                    className={`${inputCls} pr-16`}
                    autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={touched && !!errors.password}
                  />
                  <button
                    type="button"
                    onClick={() => setShow((v) => !v)}
                    className="absolute inset-y-0 right-1 my-auto h-9 cursor-pointer px-3 font-tight text-[13px] text-[var(--muted)] transition-colors hover:text-[var(--ink)]"
                    aria-label={show ? 'Hide password' : 'Show password'}
                  >
                    {show ? 'Hide' : 'Show'}
                  </button>
                </div>
              )}
            </Field>
            {mode === 'signin' && (
              <button
                type="button"
                onClick={() => setNotice({ ok: false, reason: 'not-connected', message: 'Password resets open with TOSL ID. We’re finishing it now.' })}
                className="-mt-1 cursor-pointer justify-self-start font-tight text-[13px] text-[var(--muted)] underline underline-offset-4 hover:text-[var(--ink)]"
              >
                Forgot your password?
              </button>
            )}

            <button
              type="submit"
              disabled={busy !== null}
              className="mt-2 flex h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[var(--ink)] font-lato text-[15px] font-bold text-[var(--bg)] transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-60"
            >
              {busy === 'email' && <Spinner />}
              {mode === 'create' ? 'Create TOSL ID' : 'Sign in'}
            </button>
          </form>

          {notice && !notice.ok && (
            <p role="status" className="mt-4 rounded-lg border border-[var(--line)] px-4 py-3 font-tight text-[14px] leading-relaxed">
              {notice.message}
            </p>
          )}

          <p className="mt-6 font-tight text-[14px] text-[var(--muted)]">
            {mode === 'create' ? 'Already have a TOSL ID? ' : 'New to TOS Labs? '}
            <button onClick={() => switchMode(mode === 'create' ? 'signin' : 'create')} className="cursor-pointer font-bold text-[var(--ink)] underline-offset-4 hover:underline">
              {mode === 'create' ? 'Sign in' : 'Create one'}
            </button>
          </p>

          <p className="mt-10 border-t border-[var(--line)] pt-5 font-tight text-[12.5px] leading-relaxed text-[var(--muted)]">
            {mode === 'create' ? 'By creating a TOSL ID you agree to the ' : 'By signing in you agree to the '}
            <a href="#" className="underline underline-offset-4 hover:text-[var(--ink)]">Terms</a> and{' '}
            <a href="#" className="underline underline-offset-4 hover:text-[var(--ink)]">Privacy Policy</a>.
          </p>
        </div>
      </main>
    </div>
  );
}

function Spinner() {
  return <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />;
}
