import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { ADMIN_DASH_PATH } from "./admin-routes";
import {
  appleIcon,
  pwaIcons,
  pwaIdentity,
  pwaPath,
  pwaRelease,
  supportedAdminBuild,
} from "./admin-pwa";
import {
  processPushDelivery,
  pushId,
  pushMode,
  subscriptionSchema,
  validPushEndpoint,
  validSubscriptionKey,
} from "./admin-push.server";
import worker from "./admin-pwa-worker.js?raw";

const reply = (value: unknown, status = 200) => Response.json(value, { status });
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }),
  z.object({
    action: z.literal("register"),
    label: z.string().trim().min(1).max(64),
    subscription: subscriptionSchema,
  }),
  z.object({ action: z.literal("revoke"), device: pushId }),
  z.object({ action: z.literal("test"), device: pushId }),
  z.object({ action: z.literal("logout") }),
  z.object({ action: z.literal("open"), notice: pushId }),
]);

async function parseBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("Missing request body");
  const buffer = new Uint8Array(4096);
  let used = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    if (used + part.value.length > buffer.length) {
      await reader.cancel();
      throw Error("Request too large");
    }
    buffer.set(part.value, used);
    used += part.value.length;
  }
  return actionSchema.parse(JSON.parse(new TextDecoder().decode(buffer.subarray(0, used))));
}

async function allowedDispatcher(request: Request) {
  const secret = process.env["PUSH_DISPATCH_SECRET"];
  const supplied = request.headers.get("Authorization")?.slice(7);
  if (
    !secret ||
    secret.length < 32 ||
    !supplied ||
    supplied.length > 256 ||
    !request.headers.get("Authorization")?.startsWith("Bearer ")
  )
    return false;
  const digest = async (value: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [left, right] = await Promise.all([digest(secret), digest(supplied)]);
  return left.reduce((diff, byte, index) => diff | (byte ^ right[index]!), 0) === 0;
}

export async function adminPwaResponse(request: Request, url: URL) {
  if (!url.pathname.startsWith(pwaPath + "/")) return null;
  if (!pwaRelease.enabled) return reply({ error: "Not found" }, 404);
  const asset = url.pathname.slice(pwaPath.length + 1);
  if (request.method === "GET") {
    if (asset === "manifest.webmanifest")
      return new Response(
        JSON.stringify({
          ...pwaIdentity,
          description: "Skyrun staff operations",
          start_url: ADMIN_DASH_PATH,
          scope: ADMIN_DASH_PATH,
          display: "standalone",
          theme_color: "#f7f6fd",
          background_color: "#f7f6fd",
          icons: pwaIcons,
        }),
        { headers: { "Content-Type": "application/manifest+json" } },
      );
    if (asset === "worker.js")
      return new Response(
        `self.SKYRUN_PWA=${JSON.stringify({ root: ADMIN_DASH_PATH, build: pwaRelease.build, icons: [...pwaIcons.map(({ src }) => src), appleIcon] })};\n${worker}`,
        {
          headers: {
            "Content-Type": "text/javascript; charset=utf-8",
            "Service-Worker-Allowed": ADMIN_DASH_PATH,
          },
        },
      );
    if (asset === "release.json") return reply(pwaRelease);
  }
  if (request.method !== "POST") return reply({ error: "Not found" }, 404);
  const mode = pushMode(url.hostname);
  if (asset === "dispatch") {
    if (mode === "disabled") return reply({ error: "Push delivery disabled" }, 503);
    if (!(await allowedDispatcher(request))) return reply({ error: "Unauthorized" }, 401);
    try {
      return reply(await processPushDelivery(mode));
    } catch {
      return reply({ error: "Push worker requires a retry" }, 503);
    }
  }
  if (asset !== "devices" || request.headers.get("Origin") !== url.origin)
    return reply({ error: "Forbidden" }, 403);
  const token = request.headers.get("Authorization")?.match(/^Bearer (\S{40,10000})$/)?.[1];
  if (!token) return reply({ error: "Sign in to Skyrun Admin" }, 401);
  const { data, error } = await supabaseAdmin.auth.getClaims(token);
  const user = pushId.safeParse(data?.claims.sub);
  const session = pushId.safeParse(data?.claims.session_id);
  if (error || !user.success || !session.success)
    return reply({ error: "Sign in to Skyrun Admin" }, 401);
  let act;
  try {
    act = await parseBody(request);
  } catch {
    return reply({ error: "Invalid device request" }, 400);
  }
  if (act.action !== "logout" && !supportedAdminBuild(request))
    return reply({ error: "Update Skyrun Admin before continuing" }, 426);
  const identity = { _user: user.data, _session: session.data };
  if (act.action === "open") {
    const match = await supabaseAdmin.rpc("phase10f_open_notice", { ...identity, _id: act.notice });
    return match.error || !match.data
      ? reply({ error: "Notification unavailable" }, 404)
      : reply(match.data);
  }
  const publicKey = process.env["PUSH_VAPID_PUBLIC_KEY"];
  if (
    act.action === "register" &&
    (mode === "disabled" ||
      !publicKey ||
      !validPushEndpoint(act.subscription.endpoint, mode === "mock") ||
      !(await validSubscriptionKey(act.subscription.keys.p256dh)))
  )
    return reply({ error: "This push subscription is unsupported or unavailable" }, 400);
  if (
    act.action === "test" &&
    mode !== "mock" &&
    (mode === "disabled" ||
      !process.env["PUSH_APPROVED_TEST_DEVICES"]?.split(",").includes(act.device))
  )
    return reply({ error: "This device is unavailable for testing" }, 403);
  const args = {
    ...identity,
    _operation: act.action,
    ...("device" in act && { _device: act.device }),
    ...(act.action === "register" && {
      _endpoint: act.subscription.endpoint,
      _p256dh: act.subscription.keys.p256dh,
      _auth: act.subscription.keys.auth,
      _label: act.label,
    }),
  };
  const result = await supabaseAdmin.rpc("phase10f_device", args);
  if (result.error)
    return reply(
      { error: "Device action unavailable. Check access or try again shortly." },
      result.error.code === "42501" ? 403 : 409,
    );
  return reply(
    act.action === "list"
      ? { devices: result.data, publicKey: mode === "disabled" ? null : (publicKey ?? null), mode }
      : result.data,
  );
}
