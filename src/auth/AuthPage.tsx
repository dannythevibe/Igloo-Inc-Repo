import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Logo } from '../../components/brand/Logo';
import { ParticleWordmark } from '../../components/story/ParticleWordmark';
import { requestPasswordReset, signInWithApple, signInWithEmail, signInWithGoogle, signUpWithEmail, type AuthResult } from './tosl';
import { authClient, currentUser, go } from './client';

/**
 * TOSL ID: create an account (or sign in) once, use it on every TOS Labs product.
 *
 * Design: the full screen, split in two. The form on the left under the mark;
 * on the right the TOS Labs mark in particles (the footer's effect: it
 * gathers itself, and scatters from the pointer). Buttons and fields share
 * the site's rounded rectangles. Always dark, whatever the site's day/night
 * setting.
 *
 * Provider calls live in ./tosl.ts.
 */

type Mode = 'create' | 'signin';
type Busy = null | 'google' | 'apple' | 'email';

const GoogleMark = () => (
  <svg viewBox="0 0 48 48" className="size-4" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const AppleMark = () => (
  <svg viewBox="0 0 17 20" className="size-[15px] -translate-y-px" fill="currentColor" aria-hidden>
    <path d="M14.06 10.62c-.02-2.2 1.8-3.26 1.88-3.31-1.03-1.5-2.62-1.7-3.19-1.73-1.36-.14-2.65.8-3.34.8-.69 0-1.75-.78-2.88-.76-1.48.02-2.85.86-3.61 2.19-1.54 2.67-.39 6.62 1.11 8.79.73 1.06 1.6 2.25 2.75 2.21 1.1-.04 1.52-.71 2.85-.71 1.33 0 1.71.71 2.88.69 1.19-.02 1.94-1.08 2.66-2.14.84-1.23 1.19-2.42 1.21-2.48-.03-.01-2.32-.89-2.34-3.53zM11.86 4.15c.61-.74 1.02-1.76.91-2.78-.88.04-1.94.59-2.57 1.32-.56.65-1.06 1.7-.93 2.7.98.08 1.98-.5 2.59-1.24z" />
  </svg>
);

// small line icons for the fields
const Ico = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-3 size-[15px] -translate-y-1/2 text-[#6f6f6f]" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
const MAIL = 'M3.5 6.5h17v11h-17zM3.5 7l8.5 6 8.5-6';
const KEY = 'M14.5 9.5a4 4 0 1 1-1.2 2.9L4 21.7 2.3 20l1.4-1.4L5 19.9l1.3-1.3-1.3-1.3 7.1-7.1';
const USER = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5';

const inputCls =
  'h-11 w-full rounded-xl border border-[#262626] bg-[#1a1a1a] pr-3 pl-9 text-[14px] text-[#ededed] outline-none transition-colors placeholder:text-[#666] focus:border-[#5a5a5a] aria-[invalid=true]:border-[#9b3b2e]';

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-2 block text-[13px] font-medium text-[#ededed]">
        {label}
      </label>
      {children(id)}
      {error ? (
        <p className="mt-1.5 text-[12px] text-[#ff8a70]" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-[12px] text-[#7a7a7a]">{hint}</p>
      ) : null}
    </div>
  );
}

/** The frame every TOSL ID page sits in. */
function Frame({ children }: { children: ReactNode }) {
  useEffect(() => {
    // these pages are always dark: match the browser chrome
    const meta = document.querySelector('meta[name="theme-color"]');
    const prev = meta?.getAttribute('content');
    meta?.setAttribute('content', '#0b0b0b');
    return () => void (prev && meta?.setAttribute('content', prev));
  }, []);
  return (
    <div className="relative grid min-h-dvh w-full bg-[#0b0b0b] text-[#ededed] antialiased desktop-sm:h-dvh desktop-sm:grid-cols-[minmax(420px,0.9fr)_1.1fr]">
      <a href="/" className="absolute top-6 left-7 z-10 font-lato text-[13px] font-bold text-[#8a8a8a] transition-colors hover:text-[#ededed]">
        Back to home
      </a>
      <div className="flex justify-center overflow-y-auto bg-[#111111] px-6 py-20 desktop-sm:py-12 [scrollbar-width:none]">
        <div className="my-auto flex w-full justify-center">{children}</div>
      </div>
      {/* the mark, in particles: it gathers itself, and scatters from the pointer */}
      <div className="relative hidden overflow-hidden border-l border-[#1f1f1f] desktop-sm:block">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_55%_at_50%_50%,rgba(90,140,255,0.08),transparent_70%)]" />
        <ParticleWordmark image="/assets/brand/tos-mark-white.png" fit={0.62} className="absolute inset-0" />
      </div>
    </div>
  );
}

const primaryCls = 'flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#f2f2f2] font-lato text-[14px] font-bold text-[#111] transition-colors hover:bg-white disabled:cursor-wait disabled:opacity-60';
const providerCls = 'flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-[#262626] bg-black font-lato text-[14px] font-bold text-[#ededed] transition-colors hover:border-[#444] disabled:cursor-wait disabled:opacity-60';

/** /id: sign in or create an account; /id?mode=reset&token=… (from the reset email): a new password. */
export default function AuthRoute() {
  const p = new URLSearchParams(location.search);
  const token = p.get('token');
  return p.get('mode') === 'reset' && token ? <ResetPassword token={token} /> : <AuthPage />;
}

function ResetPassword({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState(false);
  const weak = password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (weak) return setMsg('Use at least 8 characters, with letters and numbers.');
    if (!authClient) return setMsg('TOSL ID isn’t open just yet.');
    setBusy(true);
    const { error } = await authClient.resetPassword({ newPassword: password, token }).catch(() => ({ error: { message: 'Couldn’t reach TOSL ID.' } }));
    setBusy(false);
    if (error) return setMsg(error.message || 'That reset link has expired. Ask for a new one.');
    setDone(true);
  };
  return (
    <Frame>
      <form onSubmit={submit} className="w-full max-w-[300px]">
        <Logo className="mx-auto mb-10 block size-11 text-[#f2f2f2]" label="TOS Labs" />
        <h1 className="mb-6 text-center text-[17px] font-medium">{done ? 'Password changed' : 'Choose a new password'}</h1>
        {done ? (
          <button type="button" onClick={() => go('/id?mode=signin')} className={primaryCls}>
            Sign in
          </button>
        ) : (
          <div className="grid gap-5">
            <Field label="New password" hint="At least 8 characters, with letters and numbers.">
              {(id) => (
                <div className="relative">
                  <Ico d={KEY} />
                  <input id={id} type="password" autoComplete="new-password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} />
                </div>
              )}
            </Field>
            <button type="submit" disabled={busy} className={primaryCls}>
              {busy && <Spinner />} Save password
            </button>
            {msg && <p className="text-center text-[13px] text-[#9a9a9a]">{msg}</p>}
          </div>
        )}
      </form>
    </Frame>
  );
}

function AuthPage() {
  const [mode, setMode] = useState<Mode>(() => (new URLSearchParams(location.search).get('mode') === 'signin' ? 'signin' : 'create'));
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<AuthResult | null>(null);

  useEffect(() => {
    document.title = mode === 'create' ? 'Create your TOSL ID · TOS Labs' : 'Sign in · TOSL ID';
  }, [mode]);
  useEffect(() => () => void (document.title = 'TOS Labs'), []);
  // already signed in: straight to the dashboard
  useEffect(() => {
    currentUser().then((u) => u && go('/account'));
  }, []);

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
      const r = await fn();
      if (r.ok) return go('/account');
      setNotice(r);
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
    history.replaceState(null, '', m === 'signin' ? '/id?mode=signin' : '/id');
  };

  const forgot = () => {
    if (errors.email) {
      setTouched(true);
      setNotice({ ok: false, reason: 'invalid', message: 'Enter your email above first.' });
      return;
    }
    run('email', () => requestPasswordReset(email.trim()));
  };

  return (
    <Frame>
      <div className="w-full max-w-[300px]">
        <Logo className="mx-auto block size-11 text-[#f2f2f2]" label="TOS Labs" />
        <h1 className="mt-6 text-center text-[17px] font-medium tracking-[-0.01em]">{mode === 'create' ? 'Create your TOSL ID' : 'Sign in to TOSL ID'}</h1>
        <p className="mt-1.5 mb-8 text-center text-[13px] text-[#8a8a8a]">One account for everything TOS Labs makes.</p>

        <form noValidate onSubmit={submit} className="grid gap-4">
          {mode === 'create' && (
            <Field label="Name" error={touched ? errors.name : undefined}>
              {(id) => (
                <div className="relative">
                  <Ico d={USER} />
                  <input id={id} className={inputCls} autoComplete="name" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} aria-invalid={touched && !!errors.name} />
                </div>
              )}
            </Field>
          )}
          <Field label="Email" error={touched ? errors.email : undefined}>
            {(id) => (
              <div className="relative">
                <Ico d={MAIL} />
                <input id={id} type="email" inputMode="email" className={inputCls} autoComplete="email" placeholder="hello@email.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={touched && !!errors.email} />
              </div>
            )}
          </Field>
          <Field label="Password" error={touched ? errors.password : undefined} hint={mode === 'create' && !touched ? 'At least 8 characters, with letters and numbers.' : undefined}>
            {(id) => (
              <div className="relative">
                <Ico d={KEY} />
                <input
                  id={id}
                  type={show ? 'text' : 'password'}
                  className={`${inputCls} pr-14`}
                  autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                  placeholder="Your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={touched && !!errors.password}
                />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute inset-y-0 right-1 my-auto h-8 cursor-pointer px-2.5 text-[12px] text-[#7a7a7a] transition-colors hover:text-[#ededed]" aria-label={show ? 'Hide password' : 'Show password'}>
                  {show ? 'Hide' : 'Show'}
                </button>
              </div>
            )}
          </Field>
          {mode === 'signin' && (
            <button type="button" onClick={forgot} className="-mt-2 cursor-pointer justify-self-end text-[12px] text-[#8a8a8a] underline-offset-4 hover:text-[#ededed] hover:underline">
              Forgot password?
            </button>
          )}

          <button type="submit" disabled={busy !== null} className={`${primaryCls} mt-3`}>
            {busy === 'email' && <Spinner />}
            {mode === 'create' ? 'Create TOSL ID' : 'Sign in'}
          </button>
        </form>

        <p className="mt-3.5 text-center text-[12px] text-[#8a8a8a]">
          {mode === 'create' ? 'Already have a TOSL ID? ' : 'Don’t have a TOSL ID? '}
          <button onClick={() => switchMode(mode === 'create' ? 'signin' : 'create')} className="cursor-pointer text-[#ededed] underline underline-offset-[3px] hover:text-white">
            {mode === 'create' ? 'Sign in' : 'Create one'}
          </button>
        </p>

        {notice && !notice.ok && notice.message && (
          <p role="status" className="mt-5 rounded-xl border border-[#262626] bg-[#161616] px-3.5 py-2.5 text-center text-[13px] leading-relaxed text-[#bdbdbd]">
            {notice.message}
          </p>
        )}

        <div className="my-6 flex items-center gap-3 text-[11px] text-[#5f5f5f]">
          <span className="h-px flex-1 bg-[#262626]" />
          or
          <span className="h-px flex-1 bg-[#262626]" />
        </div>

        <div className="grid gap-2.5">
          <button onClick={() => run('google', signInWithGoogle)} disabled={busy !== null} className={providerCls}>
            {busy === 'google' ? <Spinner /> : <GoogleMark />}
            Continue with Google
          </button>
          <button onClick={() => run('apple', signInWithApple)} disabled={busy !== null} className={providerCls}>
            {busy === 'apple' ? <Spinner /> : <AppleMark />}
            Continue with Apple
          </button>
        </div>

        <p className="mt-7 text-center text-[11px] leading-relaxed text-[#5f5f5f]">
          By continuing you agree to the{' '}
          <a href="#" className="underline underline-offset-2 hover:text-[#ededed]">
            Terms
          </a>{' '}
          and{' '}
          <a href="#" className="underline underline-offset-2 hover:text-[#ededed]">
            Privacy Policy
          </a>
          .
        </p>
      </div>
    </Frame>
  );
}

function Spinner() {
  return <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />;
}
