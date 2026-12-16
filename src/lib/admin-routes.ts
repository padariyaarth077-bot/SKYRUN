const prefix = import.meta.env["VITE_ADMIN_PREFIX"] as string | undefined;

// Internal file-route IDs stay stable. Router rewrites own the external URL.
export const ADMIN_LOGIN_PATH = "/j1s30MRp_geRZtdPP860Rw" as const;
export const AUTH_CALLBACK_ROUTE = "/3ZiG4lFP04tFD1Iv4Vv97g/auth/callback";

const under = (pathname: string, parent: string) =>
  pathname === parent || pathname.startsWith(parent + "/");

export function isAdminRoute(pathname: string) {
  return under(pathname, "/admin");
}

export function isRetiredAdminPath(pathname: string) {
  let path: string;
  try {
    path = decodeURIComponent(pathname)
      .replace(/\/{2,}/g, "/")
      .toLowerCase();
  } catch {
    return false;
  }
  return (
    isAdminRoute(path) ||
    under(path, ADMIN_LOGIN_PATH.toLowerCase()) ||
    under(path, "/3zig4lfp04tfd1iv4v97g") ||
    under(path, "/auth")
  );
}

export function isPrivateAdminPath(pathname: string) {
  return isRetiredAdminPath(pathname) || Boolean(prefix && under(pathname, prefix + "/admin"));
}

export function adminHref(internalPath: string) {
  if (!prefix) return internalPath;
  if (internalPath === AUTH_CALLBACK_ROUTE) return prefix + "/admin/auth/callback";
  if (under(internalPath, ADMIN_LOGIN_PATH))
    return prefix + "/admin/login" + internalPath.slice(ADMIN_LOGIN_PATH.length);
  return isAdminRoute(internalPath.split(/[?#]/, 1)[0] ?? "")
    ? prefix + internalPath
    : internalPath;
}

export const ADMIN_DASH_PATH = adminHref("/admin");
export const AUTH_CALLBACK_PATH = adminHref(AUTH_CALLBACK_ROUTE);

const safeBack = new WeakMap<object, Map<string, boolean>>();

export function rememberAdminBack(router: object, key: string, allowed: boolean) {
  const entries = safeBack.get(router) ?? new Map<string, boolean>();
  entries.set(key, allowed);
  if (entries.size > 256) entries.delete(entries.keys().next().value!);
  safeBack.set(router, entries);
}

export function hasAdminBack(router: object, key: string | undefined) {
  return key !== undefined && safeBack.get(router)?.get(key) === true;
}

export function adminReturnTarget(value: unknown) {
  if (typeof value !== "string" || value.length > 2048 || !value.startsWith("/admin/")) return null;
  if (value.includes("\\") || Array.from(value).some((character) => character.charCodeAt(0) < 32))
    return null;
  const url = new URL(value, "http://admin.local");
  if (!isAdminRoute(url.pathname) || /^\/admin\/(auth|login)(\/|$)/.test(url.pathname)) return null;
  return url.pathname + url.search + url.hash;
}

export function adminParent(pathname: string, hasConversation: boolean) {
  if (pathname.startsWith("/admin/leads/") && pathname !== "/admin/leads/") return "/admin/leads";
  if (pathname.startsWith("/admin/customer/")) return "/admin/customers";
  if (pathname.startsWith("/admin/booking/")) return "/admin/m/bookings";
  if (pathname.startsWith("/admin/quote/")) return "/admin/m/quotes";
  if (pathname.startsWith("/admin/ride-request/")) return "/admin/m/ride-requests";
  if (pathname.startsWith("/admin/document/"))
    return pathname.startsWith("/admin/document/invoice/")
      ? "/admin/m/invoices"
      : "/admin/m/receipts";
  if (pathname === "/admin/chat-conversations" && hasConversation)
    return "/admin/chat-conversations";
  if (/^\/admin\/m\/(contact-messages|ride-enquiries)$/.test(pathname)) return "/admin/inbox";
  if (pathname.startsWith("/admin/m/") && !/\/(ride-requests|notifications)\/?$/.test(pathname))
    return "/admin";
  if (pathname === "/admin/settings") return "/admin";
  return null;
}

export const adminRewrite = {
  input({ url }: { url: URL }) {
    if (!prefix) return;
    const root = prefix + "/admin";
    if (under(url.pathname, root)) {
      const path = url.pathname.slice(prefix.length);
      url.pathname =
        path === "/admin/auth/callback" || path === "/admin/auth/callback/"
          ? AUTH_CALLBACK_ROUTE
          : under(path, "/admin/login")
            ? ADMIN_LOGIN_PATH + path.slice("/admin/login".length)
            : path;
      return url;
    }
    if (isRetiredAdminPath(url.pathname)) {
      url.pathname = "/__skyrun_not_found";
      return url;
    }
    return undefined;
  },
  output({ url }: { url: URL }) {
    url.pathname = adminHref(url.pathname);
    return url;
  },
};
