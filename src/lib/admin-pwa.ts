import { ADMIN_DASH_PATH } from "./admin-routes";

export const pwaPath = ADMIN_DASH_PATH + "/pwa";
const staging = import.meta.env["VITE_SKYRUN_STAGING"] === true;
export const pwaIdentity = staging
  ? { id: "/skyrun-staging-app", name: "Skyrun Admin Staging", short_name: "Skyrun Test" }
  : { id: "/skyrun-admin-app", name: "Skyrun Admin", short_name: "Skyrun" };
export const pwaRelease = {
  enabled: import.meta.env["VITE_ADMIN_PWA"] === true,
  build: Number(import.meta.env["VITE_PWA_BUILD"] ?? 1000),
  minimum: Number(import.meta.env["VITE_PWA_MIN_BUILD"] ?? 0),
  date: "2026-11-30",
  notes: staging
    ? "The Unified Inbox can display signed Instagram dashboard samples on staging."
    : "iPhone installs use the gold crest without the black square. Lock-screen notifications are titled Skyrun Limo.",
};

export const pwaIcons = [
  { src: "/branding/skyrun-pwa-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
  { src: "/branding/skyrun-pwa-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
  {
    src: "/branding/skyrun-pwa-maskable.png",
    sizes: "512x512",
    type: "image/png",
    purpose: "maskable",
  },
];
export const appleIcon = "/branding/skyrun-pwa-apple.png";

export function supportedAdminBuild(request: Request) {
  const build = request.headers.get("X-Skyrun-App-Build");
  return (
    !pwaRelease.enabled ||
    !pwaRelease.minimum ||
    (!!build && /^\d{1,12}$/.test(build) && Number(build) >= pwaRelease.minimum)
  );
}
