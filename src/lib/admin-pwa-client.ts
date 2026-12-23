import { supabase } from "@/integrations/supabase/client";
import { ADMIN_DASH_PATH } from "./admin-routes";
import { pwaPath, pwaRelease } from "./admin-pwa";

export const pushOwnerKey = "skyrun-admin-push-owner";
export async function pwaAction(body: Record<string, unknown>, signal?: AbortSignal) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw Error("Sign in to manage this device.");
  const response = await fetch(pwaPath + "/devices", {
    method: "POST",
    cache: "no-store",
    signal: signal ?? null,
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      "Content-Type": "application/json",
      "X-Skyrun-App-Build": String(pwaRelease.build),
    },
    body: JSON.stringify(body),
  });
  if (!response.ok)
    throw Error(
      response.status === 426
        ? "Update Skyrun Admin before continuing."
        : "This device action could not be completed.",
    );
  return response.json() as Promise<unknown>;
}

export async function removeLocalPush() {
  localStorage.removeItem(pushOwnerKey);
  void navigator.clearAppBadge?.().catch(() => {});
  const registration = await navigator.serviceWorker?.getRegistration(ADMIN_DASH_PATH);
  registration?.active?.postMessage({ type: "CLEAR_ALERTS" });
  const subscription = await registration?.pushManager?.getSubscription();
  if (subscription) await subscription.unsubscribe();
}

export async function revokeCurrentPush() {
  const deadline = AbortSignal.timeout(2500);
  await Promise.race([
    Promise.allSettled([pwaAction({ action: "logout" }, deadline), removeLocalPush()]),
    new Promise<void>((resolve) =>
      deadline.addEventListener("abort", () => resolve(), { once: true }),
    ),
  ]);
}
