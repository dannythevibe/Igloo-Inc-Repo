import { authClient } from "./client";

/**
 * TOSL ID: one account for every product TOS Labs makes.
 *
 * The auth page calls only these functions. They talk to Neon Auth (Managed
 * Better Auth) through ./client. If VITE_NEON_AUTH_URL isn't set, every call
 * resolves to `not-connected` and the page shows a friendly notice instead.
 *
 * Google: works in development on Neon's shared credentials; production needs
 * your own Google OAuth client. Apple: always needs your own Services ID, key,
 * Team ID and Key ID, and an HTTPS site (Apple refuses localhost). See README.
 */

export type AuthResult =
  | { ok: true; user: { id: string; email?: string; name?: string } }
  | { ok: false; reason: "not-connected" | "invalid" | "cancelled" | "error"; message: string };

const NOT_CONNECTED: AuthResult = {
  ok: false,
  reason: "not-connected",
  message: "TOSL ID isn't open just yet. We're finishing it now.",
};

/** Where a signed-in user lands. */
const HOME = "/account";

type BAError = { message?: string; status?: number; code?: string } | null | undefined;

/** Turn a provider error into a sentence a person can act on. */
function explain(error: BAError, fallback: string): AuthResult {
  const code = (error?.code || "").toUpperCase();
  const msg = error?.message || "";
  if (code.includes("INVALID_EMAIL_OR_PASSWORD") || /invalid (email|password)/i.test(msg))
    return { ok: false, reason: "invalid", message: "That email and password don't match. Check them and try again." };
  if (code.includes("USER_ALREADY_EXISTS") || /already exists/i.test(msg))
    return { ok: false, reason: "invalid", message: "There's already a TOSL ID with that email. Sign in instead." };
  if (code.includes("PASSWORD_TOO_SHORT")) return { ok: false, reason: "invalid", message: "That password is too short." };
  if (error?.status === 429) return { ok: false, reason: "error", message: "Too many attempts. Wait a minute, then try again." };
  return { ok: false, reason: "error", message: msg || fallback };
}

async function social(provider: "google" | "apple"): Promise<AuthResult> {
  if (!authClient) return NOT_CONNECTED;
  try {
    // leaves the page for Google / Apple, then returns to the dashboard
    const { error } = await authClient.signIn.social({ provider, callbackURL: window.location.origin + HOME });
    if (error) return explain(error, `Couldn't reach ${provider === "google" ? "Google" : "Apple"}. Please try again.`);
    return { ok: false, reason: "cancelled", message: "" }; // the browser is navigating away
  } catch {
    return { ok: false, reason: "error", message: "Couldn't start sign-in. Check your connection and try again." };
  }
}

export const signInWithGoogle = () => social("google");
export const signInWithApple = () => social("apple");

export async function signUpWithEmail(input: { name: string; email: string; password: string }): Promise<AuthResult> {
  if (!authClient) return NOT_CONNECTED;
  try {
    const { data, error } = await authClient.signUp.email(input);
    if (error || !data?.user) return explain(error, "Couldn't create your TOSL ID. Please try again.");
    return { ok: true, user: { id: data.user.id, email: data.user.email, name: data.user.name } };
  } catch {
    return { ok: false, reason: "error", message: "Couldn't reach TOSL ID. Check your connection and try again." };
  }
}

export async function signInWithEmail(input: { email: string; password: string }): Promise<AuthResult> {
  if (!authClient) return NOT_CONNECTED;
  try {
    const { data, error } = await authClient.signIn.email(input);
    if (error || !data?.user) return explain(error, "Couldn't sign you in. Please try again.");
    return { ok: true, user: { id: data.user.id, email: data.user.email, name: data.user.name } };
  } catch {
    return { ok: false, reason: "error", message: "Couldn't reach TOSL ID. Check your connection and try again." };
  }
}

/** Email a password-reset link. */
export async function requestPasswordReset(email: string): Promise<AuthResult> {
  if (!authClient) return NOT_CONNECTED;
  try {
    const { error } = await authClient.requestPasswordReset({ email, redirectTo: window.location.origin + "/id?mode=reset" });
    if (error) return explain(error, "Couldn't send the reset email. Please try again.");
    return { ok: false, reason: "cancelled", message: "If there's a TOSL ID for that email, a reset link is on its way." };
  } catch {
    return { ok: false, reason: "error", message: "Couldn't reach TOSL ID. Check your connection and try again." };
  }
}
