import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { AUTH_CALLBACK_PATH } from "@/lib/admin-routes";
import { enforcePublicBudget } from "@/lib/public-budget.server";

export async function requestStaffRecovery(email: string) {
  const requestOrigin = new URL(getRequest().url).origin;
  const supabaseUrl = process.env["SUPABASE_URL"];
  const production = supabaseUrl === "https://cudisqrugjupstgdeqac.supabase.co";
  const isolated = supabaseUrl === "http://127.0.0.1:56341"
    && process.env["SKYRUN_RELEASE_ENV"] === "local"
    && /^http:\/\/127\.0\.0\.1:\d+$/.test(requestOrigin);
  if ((!production || requestOrigin !== "https://skyrunlimo.com") && !isolated) return;

  try {
    await enforcePublicBudget("lead", "admin-recovery");
    const { data: allowed, error } = await supabaseAdmin.rpc("admin_recovery_recipient", {
      _email: email,
    });
    if (error) throw new Error("Staff recovery eligibility check failed");
    if (!allowed) return;

    const { error: deliveryError } = await supabaseAdmin.auth.resetPasswordForEmail(email, {
      redirectTo: new URL(AUTH_CALLBACK_PATH, requestOrigin).href,
    });
    if (deliveryError) console.warn("[admin-recovery] Auth delivery did not complete", deliveryError.code);
  } catch {
    console.warn("[admin-recovery] Recovery request could not be processed");
  }
}
