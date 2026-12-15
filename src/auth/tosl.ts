/**
 * TOSL ID: one account for every product TOS Labs makes.
 *
 * This is the only place the auth page talks to an identity provider. Right
 * now there is NO backend, so every call resolves to `{ ok: false, reason:
 * "not-connected" }` and the page shows a friendly "not open yet" notice.
 * Nothing is stored and nothing is faked.
 *
 * To connect a real provider, replace the bodies below (keep the signatures):
 *
 *   - Neon Auth (Managed Better Auth) / Better Auth: `authClient.signIn.social({ provider: "google" | "apple" })`,
 *     `authClient.signUp.email({ email, password, name })`, `authClient.signIn.email({ email, password })`.
 *   - Firebase Auth: `signInWithPopup(auth, new GoogleAuthProvider())`, `new OAuthProvider("apple.com")`,
 *     `createUserWithEmailAndPassword`, `signInWithEmailAndPassword`.
 *   - Clerk / Auth0: their hosted flows or SDK equivalents.
 *
 * Google and Apple both need OAuth client credentials registered to this domain:
 *   - Google: an OAuth 2.0 Client ID (Google Cloud Console), with the site's origin and redirect URI allowed.
 *   - Apple: an Apple Developer account, a Services ID for "Sign in with Apple", a key, and the verified domain.
 * Keep secrets on the server (or in the provider's dashboard), never in this file.
 *
 * A single TOSL ID across products is usually done by running one identity
 * service at an auth domain (e.g. id.<your-domain>) that every product signs in
 * against (OIDC), so the same account and session work everywhere.
 */

export type AuthResult =
  | { ok: true; user: { id: string; email?: string; name?: string } }
  | { ok: false; reason: "not-connected" | "invalid" | "cancelled" | "error"; message: string };

const NOT_CONNECTED: AuthResult = {
  ok: false,
  reason: "not-connected",
  message: "TOSL ID isn't open just yet. We're finishing it now. Leave your email on the main site and we'll tell you the moment it's live.",
};

const pending = () => new Promise<AuthResult>((r) => setTimeout(() => r(NOT_CONNECTED), 650));

export function signInWithGoogle(): Promise<AuthResult> {
  // TODO: connect Google (OAuth client ID required). See the note at the top of this file.
  return pending();
}

export function signInWithApple(): Promise<AuthResult> {
  // TODO: connect Sign in with Apple (Services ID + key required). See the note at the top of this file.
  return pending();
}

export function signUpWithEmail(_input: { name: string; email: string; password: string }): Promise<AuthResult> {
  // TODO: create the account with the provider (and send the verification email).
  return pending();
}

export function signInWithEmail(_input: { email: string; password: string }): Promise<AuthResult> {
  // TODO: sign in with the provider.
  return pending();
}
