import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { Button } from "@/components/ui/button";

function createOfferAuthClient() {
  return createClient(
    import.meta.env["VITE_SUPABASE_URL"],
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
    {
      auth: {
        storageKey: "skyrun-first-ride-otp",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
}

export function FirstRideEmailVerification({
  email,
  verified,
  onVerified,
}: {
  email: string;
  verified: boolean;
  onVerified: (email: string, token: string) => void;
}) {
  const client = useRef<ReturnType<typeof createOfferAuthClient> | null>(null);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [retryAt, setRetryAt] = useState(0);

  useEffect(() => {
    if (retryAt === 0) return;
    const timeout = window.setTimeout(() => setRetryAt(0), Math.max(0, retryAt - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [retryAt]);

  async function sendCode() {
    setBusy(true);
    setMessage("");
    try {
      client.current ??= createOfferAuthClient();
      const { error } = await client.current.auth.signInWithOtp({ email });
      if (error) throw error;
      setSent(true);
      setCode("");
      setRetryAt(Date.now() + 60_000);
      setMessage("Code sent. Check your inbox and spam folder.");
    } catch {
      setMessage("We couldn't send a code right now. Wait a moment and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyCode() {
    if (!client.current || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    setMessage("");
    try {
      const { data, error } = await client.current.auth.verifyOtp({
        email,
        token: code,
        type: "email",
      });
      if (error || !data.session || !data.user?.email_confirmed_at) throw new Error();
      onVerified(email, data.session.access_token);
    } catch {
      setMessage("That code could not be verified. Check the latest email or request a new code.");
    } finally {
      setBusy(false);
    }
  }

  if (verified) {
    return <p role="status">Email verified. SkyRun checks first-ride eligibility when you submit.</p>;
  }

  return (
    <div className="journey-offer-email">
      <p>Verify {email} to request 20% off your first ride.</p>
      {sent && (
        <>
          <label htmlFor="first-ride-email-code">Six-digit email code</label>
          <div>
            <input
              id="first-ride-email-code"
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  if (!busy) void verifyCode();
                }
              }}
            />
            <Button type="button" disabled={busy || code.length !== 6} onClick={verifyCode}>
              Verify email
            </Button>
          </div>
        </>
      )}
      <Button type="button" variant="outline" disabled={busy || retryAt !== 0} onClick={sendCode}>
        {sent ? "Send a new code" : "Send email code"}
      </Button>
      <p aria-live="polite">{message}</p>
    </div>
  );
}
