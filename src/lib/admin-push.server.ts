import { buildPushPayload } from "@block65/webcrypto-web-push";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const pushId = z.string().uuid();
const endpointHosts = new Set([
  "fcm.googleapis.com",
  "web.push.apple.com",
  "updates.push.services.mozilla.com",
]);
export function validPushEndpoint(value: string, mock = false) {
  try {
    const url = new URL(value);
    return (
      value.length <= 2048 &&
      url.href === value &&
      url.protocol === "https:" &&
      !url.port &&
      !url.username &&
      !url.password &&
      !url.hash &&
      !url.search &&
      url.pathname.length > 1 &&
      (endpointHosts.has(url.hostname) || (mock && url.hostname === "push.skyrun.test"))
    );
  } catch {
    return false;
  }
}

export function pushMode(hostname: string) {
  const mode = process.env["PUSH_MODE"];
  if (import.meta.env["VITE_SKYRUN_STAGING"] === true)
    return mode === "mock" &&
      hostname === "skyrun-staging.skyrunlimo.com" &&
      process.env["SUPABASE_URL"] === import.meta.env["VITE_SUPABASE_URL"]
      ? "mock"
      : "disabled";
  if (
    mode === "mock" &&
    ["127.0.0.1", "localhost"].includes(hostname) &&
    process.env["SUPABASE_URL"] === "http://127.0.0.1:56341"
  )
    return "mock";
  if (mode === "live" && process.env["PUSH_VAPID_PRIVATE_KEY"] && process.env["PUSH_VAPID_SUBJECT"])
    return "live";
  return "disabled";
}

export const subscriptionSchema = z.object({
  endpoint: z.string().max(2048),
  keys: z.object({
    p256dh: z.string().regex(/^B[A-Za-z0-9_-]{86}$/),
    auth: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
  }),
});
export async function validSubscriptionKey(value: string) {
  try {
    const bytes = Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
      char.charCodeAt(0),
    );
    await crypto.subtle.importKey("raw", bytes, { name: "ECDH", namedCurve: "P-256" }, false, []);
    return true;
  } catch {
    return false;
  }
}
const claimSchema = z.object({
  id: pushId,
  notice: pushId.nullable(),
  kind: z.string().max(40),
  unread: z.number().int().nonnegative(),
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
});

export async function processPushDelivery(mode: "mock" | "live") {
  const lease = crypto.randomUUID();
  const claim = await supabaseAdmin.rpc("phase10f_claim_push", { _lease: lease });
  if (claim.error) throw Error("Push queue unavailable");
  if (!claim.data) return { processed: false };
  const parsed = claimSchema.safeParse(claim.data);
  if (!parsed.success) return { processed: true, canceled: true };
  const job = parsed.data;
  const finish = async (status: number) => {
    const result = await supabaseAdmin.rpc("phase10f_finish_push", {
      _delivery: job.id,
      _lease: lease,
      _status: status,
    });
    if (result.error || !result.data) throw Error("Push result requires reconciliation");
    return {
      processed: true,
      providerAccepted: status >= 200 && status < 300,
      simulated: mode === "mock",
    };
  };
  if (!validPushEndpoint(job.endpoint, mode === "mock")) return finish(-1);
  const payload = { id: job.notice, tag: job.id, kind: job.kind, unread: job.unread };
  let status = 0;
  try {
    const init =
      mode === "live"
        ? await buildPushPayload(
            {
              data: JSON.stringify(payload),
              options: { ttl: 180, topic: job.id.replaceAll("-", "") },
            },
            {
              endpoint: job.endpoint,
              expirationTime: null,
              keys: { p256dh: job.p256dh, auth: job.auth },
            },
            {
              subject: process.env["PUSH_VAPID_SUBJECT"]!,
              publicKey: process.env["PUSH_VAPID_PUBLIC_KEY"]!,
              privateKey: process.env["PUSH_VAPID_PRIVATE_KEY"]!,
            },
          )
        : null;
    const allowed = await supabaseAdmin.rpc("phase10f_push_allowed", {
      _delivery: job.id,
      _lease: lease,
    });
    if (allowed.error) throw Error("Push eligibility unavailable");
    if (!allowed.data) return finish(-1);
    if (mode === "mock") {
      const outcome = new URL(job.endpoint).pathname.split("/").at(-1);
      status = outcome === "gone" ? 410 : outcome === "retry" ? 503 : 201;
    } else if (init) {
      status = (
        await fetch(job.endpoint, { ...init, redirect: "error", signal: AbortSignal.timeout(8000) })
      ).status;
    }
  } catch {
    // A connection failure is uncertain. The delivery ID remains stable across retries.
  }
  return finish(status);
}
