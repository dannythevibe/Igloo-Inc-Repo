import { createAuthClient } from "@neon/auth";

/**
 * The one TOSL ID client. Identity is Neon Auth (Managed Better Auth): it hosts
 * sign-up, sign-in, Google, Apple, sessions and passwords. Set the branch's
 * Auth URL in .env as VITE_NEON_AUTH_URL (see .env.example).
 *
 * Without it the site still builds and runs; TOSL ID pages say it isn't open yet.
 */
export const AUTH_URL = (import.meta.env.VITE_NEON_AUTH_URL as string | undefined) || "";
export const authConfigured = AUTH_URL.length > 0;

export const authClient = authConfigured ? createAuthClient(AUTH_URL) : null;

export type TOSLUser = { id: string; name: string; email: string; image?: string | null; emailVerified?: boolean; createdAt?: string | Date };

/** The signed-in user, or null. */
export async function currentUser(): Promise<TOSLUser | null> {
  if (!authClient) return null;
  try {
    const { data } = await authClient.getSession();
    return (data?.user as TOSLUser | undefined) ?? null;
  } catch {
    return null;
  }
}

/** A short-lived token proving who the user is, for the TOSL ID API. */
async function bearer(): Promise<string> {
  if (!authClient) throw new Error("TOSL ID isn't configured.");
  const { data, error } = await authClient.token();
  if (error || !data?.token) throw new Error("Your session has ended. Please sign in again.");
  return data.token;
}

/** Call the TOSL ID API (the Worker at /api) as the signed-in user. */
export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? "GET",
    headers: { authorization: `Bearer ${await bearer()}`, ...(init.body !== undefined ? { "content-type": "application/json" } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((out as { error?: string }).error || `Request failed (${res.status})`);
  return out as T;
}

/** Client-side navigation between the site's pages. */
export function go(path: string) {
  window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}
