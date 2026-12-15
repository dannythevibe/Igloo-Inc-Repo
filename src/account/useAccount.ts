import { useCallback, useEffect, useMemo, useState } from "react";
import { api, authClient, authConfigured, go, type TOSLUser } from "../auth/client";
import { catalog } from "../../shared/catalog";

/**
 * Everything the dashboard shows and does, in one place.
 *
 * Live: identity, sign-in methods and devices come from Neon Auth; product
 * accounts come from the TOSL ID API (the Worker at /api).
 *
 * Preview (no VITE_NEON_AUTH_URL, or ?preview): the same screens over sample
 * data held in memory, clearly labelled, so the design can be reviewed before
 * the backend is connected. Nothing is sent anywhere in preview.
 */

export type ProductSettings = { updates?: boolean; beta?: boolean; analytics?: boolean };
export type ProductAccount = { product: string; createdAt: string; lastOpenedAt: string | null; settings: ProductSettings };
export type Session = { id: string; token: string; userAgent?: string | null; ipAddress?: string | null; createdAt: string; updatedAt?: string; expiresAt?: string };
export type LinkedAccount = { id?: string; providerId: string; accountId?: string; createdAt?: string };

export type AccountState = {
  status: "loading" | "ready" | "signed-out" | "error";
  preview: boolean;
  error: string;
  user: TOSLUser | null;
  products: ProductAccount[];
  sessions: Session[];
  currentToken: string;
  linked: LinkedAccount[];
};

const now = () => new Date().toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 864e5).toISOString();

function sample(): AccountState {
  return {
    status: "ready",
    preview: true,
    error: "",
    user: { id: "preview", name: "Ada Okafor", email: "ada@example.com", emailVerified: true, createdAt: daysAgo(214) },
    products: [
      { product: catalog[0].slug, createdAt: daysAgo(120), lastOpenedAt: daysAgo(1), settings: { updates: true, beta: true, analytics: true } },
      { product: catalog[1].slug, createdAt: daysAgo(64), lastOpenedAt: daysAgo(9), settings: { updates: true, beta: false, analytics: true } },
      { product: catalog[3].slug, createdAt: daysAgo(12), lastOpenedAt: null, settings: { updates: false, beta: false, analytics: false } },
    ],
    sessions: [
      { id: "s1", token: "current", userAgent: navigator.userAgent, ipAddress: "102.89.x.x", createdAt: daysAgo(3), updatedAt: now() },
      { id: "s2", token: "other-1", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1", ipAddress: "102.89.x.x", createdAt: daysAgo(18), updatedAt: daysAgo(2) },
      { id: "s3", token: "other-2", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15", ipAddress: "41.58.x.x", createdAt: daysAgo(40), updatedAt: daysAgo(11) },
    ],
    currentToken: "current",
    linked: [{ providerId: "google" }, { providerId: "credential" }],
  };
}

const EMPTY: AccountState = { status: "loading", preview: false, error: "", user: null, products: [], sessions: [], currentToken: "", linked: [] };

export function useAccount() {
  const preview = useMemo(() => !authConfigured || new URLSearchParams(location.search).has("preview"), []);
  const [s, setS] = useState<AccountState>(() => (preview ? sample() : EMPTY));
  const patch = (p: Partial<AccountState>) => setS((x) => ({ ...x, ...p }));

  const load = useCallback(async () => {
    if (preview || !authClient) return;
    try {
      const { data } = await authClient.getSession();
      if (!data?.user) {
        patch({ status: "signed-out" });
        go("/id?mode=signin");
        return;
      }
      const [me, sessions, linked] = await Promise.all([
        api<{ products: ProductAccount[] }>("/me").catch((e: Error) => {
          patch({ error: e.message });
          return { products: [] as ProductAccount[] };
        }),
        authClient.listSessions().then((r) => (r.data as Session[] | null) ?? []).catch(() => [] as Session[]),
        authClient.listAccounts().then((r) => (r.data as LinkedAccount[] | null) ?? []).catch(() => [] as LinkedAccount[]),
      ]);
      patch({
        status: "ready",
        user: data.user as TOSLUser,
        currentToken: (data.session as { token?: string } | undefined)?.token ?? "",
        products: me.products,
        sessions,
        linked,
      });
    } catch (e) {
      patch({ status: "error", error: e instanceof Error ? e.message : "Couldn't load your TOSL ID." });
    }
  }, [preview]);

  useEffect(() => {
    load();
  }, [load]);

  // ── actions ────────────────────────────────────────────────────────────────
  const joined = (slug: string) => s.products.find((p) => p.product === slug);

  /** Create your account on a product. */
  const join = async (slug: string) => {
    if (preview) {
      patch({ products: [...s.products, { product: slug, createdAt: now(), lastOpenedAt: null, settings: { updates: true, beta: false, analytics: true } }] });
      return;
    }
    const { product } = await api<{ product: ProductAccount }>(`/me/products/${slug}`, { method: "PUT", body: {} });
    setS((x) => ({ ...x, products: [...x.products.filter((p) => p.product !== slug), product] }));
  };

  /** Open a product as yourself: it receives a short-lived TOSL ID token in the URL fragment (never sent to servers or logs). */
  const open = async (slug: string) => {
    const item = catalog.find((c) => c.slug === slug);
    if (!item?.url) return false;
    let target = item.url;
    if (!preview && authClient) {
      const { data } = await authClient.token();
      api(`/me/products/${slug}/open`, { method: "POST" }).catch(() => {});
      if (data?.token) target += `#tosl_token=${encodeURIComponent(data.token)}`;
    }
    window.open(target, "_blank", "noopener");
    setS((x) => ({ ...x, products: x.products.map((p) => (p.product === slug ? { ...p, lastOpenedAt: now() } : p)) }));
    return true;
  };

  const updateSettings = async (slug: string, settings: ProductSettings) => {
    setS((x) => ({ ...x, products: x.products.map((p) => (p.product === slug ? { ...p, settings: { ...p.settings, ...settings } } : p)) }));
    if (!preview) await api(`/me/products/${slug}`, { method: "PATCH", body: { settings } }).catch(() => load());
  };

  /** Remove your account (and its data) from one product. */
  const leave = async (slug: string) => {
    if (!preview) await api(`/me/products/${slug}`, { method: "DELETE" });
    setS((x) => ({ ...x, products: x.products.filter((p) => p.product !== slug) }));
  };

  const rename = async (name: string) => {
    if (!preview && authClient) {
      const { error } = await authClient.updateUser({ name });
      if (error) throw new Error(error.message || "Couldn't save your name.");
    }
    setS((x) => ({ ...x, user: x.user ? { ...x.user, name } : x.user }));
  };

  const changePassword = async (currentPassword: string, newPassword: string) => {
    if (preview || !authClient) return;
    const { error } = await authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true });
    if (error) throw new Error(error.message || "Couldn't change your password.");
    load();
  };

  const signOutDevice = async (token: string) => {
    if (!preview && authClient) {
      const { error } = await authClient.revokeSession({ token });
      if (error) throw new Error(error.message || "Couldn't sign that device out.");
    }
    setS((x) => ({ ...x, sessions: x.sessions.filter((d) => d.token !== token) }));
  };

  const signOutOthers = async () => {
    if (!preview && authClient) {
      const { error } = await authClient.revokeOtherSessions();
      if (error) throw new Error(error.message || "Couldn't sign the other devices out.");
    }
    setS((x) => ({ ...x, sessions: x.sessions.filter((d) => d.token === x.currentToken) }));
  };

  const signOut = async () => {
    if (!preview && authClient) await authClient.signOut().catch(() => {});
    go(preview ? "/" : "/id?mode=signin");
  };

  /** Delete the TOSL ID: every product account first, then the identity itself. */
  const deleteEverything = async (password?: string) => {
    if (preview || !authClient) {
      go("/");
      return;
    }
    await api("/me", { method: "DELETE" });
    const { error } = await authClient.deleteUser(password ? { password } : {});
    if (error) throw new Error(error.message || "Your product data is gone, but the account itself couldn't be deleted. Sign in again and retry.");
    await authClient.signOut().catch(() => {});
    go("/");
  };

  const hasPassword = s.linked.some((a) => a.providerId === "credential");

  return { ...s, joined, join, open, updateSettings, leave, rename, changePassword, signOutDevice, signOutOthers, signOut, deleteEverything, hasPassword, reload: load };
}
