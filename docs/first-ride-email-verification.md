# First-ride email verification

SkyRun verifies the email on SKYRUNFIRST20 bookings through Supabase Auth. The booking server requires a recent email code and checks the authenticated email again. The booking database checks the verified account, contact details, and ride history before granting eligibility. A repeat request can still go to the admin inbox at the regular rate.

## Resend setup for a hosted release

1. Connect Resend to the matching Supabase Auth project through the [Resend integration](https://resend.com/supabase) or [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp). Use a sender on the verified SkyRun domain and store its sending credentials in the provider settings.
2. In **Authentication → Email Templates**, use [first-ride-email-code.html](../supabase/templates/first-ride-email-code.html) for **Magic Link** and [confirm-signup-with-code.html](../supabase/templates/confirm-signup-with-code.html) for **Confirm signup**. The signup template also provides the existing account confirmation link. Set a six-digit code and a short validity period, such as 10 minutes, and retain the Auth send and verification limits. Enable email confirmation and keep phone sign-in disabled so the verification method represents an email code.
3. Apply the first-ride email confirmation migration to the booking database with the website release. Verify the emails for a new address and an existing one in staging. A successful signup or email-code test in the local Mailpit inbox only verifies the local delivery path.
