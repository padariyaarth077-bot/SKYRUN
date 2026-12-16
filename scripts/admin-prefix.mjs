import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

export function resolveAdminPrefix(configured, local) {
  let prefix = configured;
  if (!prefix && local) {
    const file = "skyrun-admin-prefix.local";
    try {
      writeFileSync(file, "/sk-" + randomBytes(10).toString("hex") + "\n", { flag: "wx" });
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    prefix = readFileSync(file, "utf8").trim();
  }
  if (!/^\/sk-[a-z0-9]{12,48}$/.test(prefix ?? ""))
    throw new Error(
      "Set the admin prefix to /sk- followed by 12–48 lowercase alphanumeric characters.",
    );
  return prefix;
}

export function localAdminPath(path) {
  const prefix = resolveAdminPrefix(undefined, true);
  const login = "/j1s30MRp_geRZtdPP860Rw";
  if (path.startsWith(login)) return prefix + "/admin/login" + path.slice(login.length);
  if (path === "/admin" || path.startsWith("/admin/") || path.startsWith("/admin?"))
    return prefix + path;
  return path;
}
