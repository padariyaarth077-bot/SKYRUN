// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { workerName } from "./scripts/release-target.mjs";
import { resolveAdminPrefix } from "./scripts/admin-prefix.mjs";

const releaseEnvironment = process.env["SKYRUN_RELEASE_ENV"] ?? "local";
const staging = releaseEnvironment === "staging";
if (staging) {
  const ref = process.env["VITE_SUPABASE_PROJECT_ID"];
  if (
    !ref ||
    !/^[a-z]{20}$/.test(ref) ||
    ["cudisqrugjupstgdeqac", "xahvwghacqbapfrgazxh"].includes(ref) ||
    process.env["VITE_SUPABASE_URL"] !== `https://${ref}.supabase.co` ||
    !process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]?.startsWith("sb_publishable_")
  )
    throw new Error("Staging requires a separate hosted Supabase project and publishable key.");
}
const pwaBuild = Number(process.env["SKYRUN_PWA_BUILD"] ?? 1000);
const pwaMinimum = Number(process.env["SKYRUN_PWA_MIN_BUILD"] ?? 0);
if (
  !Number.isSafeInteger(pwaBuild) ||
  pwaBuild < 1 ||
  !Number.isSafeInteger(pwaMinimum) ||
  pwaMinimum < 0 ||
  pwaMinimum > pwaBuild
)
  throw new Error("Invalid Skyrun PWA build or minimum build.");
const nitro = {
  preset: "cloudflare-module",
  cloudflare: {
    deployConfig: true,
    wrangler: {
      name: workerName(releaseEnvironment, process.env["SKYRUN_WORKER"]),
      workers_dev: false,
      preview_urls: false,
      ...(releaseEnvironment === "production" && {
        account_id: "c87ce33af5e41a495ad649318a8a2468",
      }),
      ...(staging && {
        account_id: "c87ce33af5e41a495ad649318a8a2468",
        routes: [{ pattern: "skyrun-staging.skyrunlimo.com", custom_domain: true }],
        observability: {
          enabled: false,
          redact_query_string: true,
          logs: { invocation_logs: false },
        },
      }),
    },
  },
};

export default defineConfig({
  nitro,
  vite: {
    define: {
      "import.meta.env.VITE_SKYRUN_STAGING": JSON.stringify(staging),
      "import.meta.env.VITE_ADMIN_PWA": JSON.stringify(
        releaseEnvironment === "local" ||
          (releaseEnvironment === "staging" && process.env["SKYRUN_ENABLE_ADMIN_PWA"] === "1"),
      ),
      "import.meta.env.VITE_PWA_BUILD": JSON.stringify(pwaBuild),
      "import.meta.env.VITE_PWA_MIN_BUILD": JSON.stringify(pwaMinimum),
      "import.meta.env.VITE_ADMIN_PREFIX": JSON.stringify(
        releaseEnvironment === "production" && !process.env["VITE_ADMIN_PREFIX"]
          ? ""
          : resolveAdminPrefix(process.env["VITE_ADMIN_PREFIX"], releaseEnvironment === "local"),
      ),
    },
  },
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
});
