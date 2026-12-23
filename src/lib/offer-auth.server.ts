export async function requireEmailConfirmation() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Missing customer auth configuration");
  const response = await fetch(new URL("/auth/v1/settings", url), {
    headers: { apikey: key },
    cache: "no-store",
    signal: AbortSignal.timeout(5000),
  });
  const settings: { mailer_autoconfirm?: boolean; external?: { phone?: boolean } } = response.ok
    ? await response.json()
    : {};
  if (settings.mailer_autoconfirm !== false || settings.external?.phone !== false) {
    throw new Error("The email-only offer verification settings are unavailable");
  }
}
