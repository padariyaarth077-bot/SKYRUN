import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { firstRideCoupon, isFirstRideCoupon, legacyFirstRideCoupon, qrRideCoupon, qrRideSource } from "@/lib/qr-ride";
import { regularRideSchema } from "@/lib/regular-booking.shared";
import { rideEnquirySchema, rideEnquirySubject } from "@/lib/ride-enquiry.shared";

const qrRideSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("regular"),
    source: z.literal(qrRideSource),
    coupon: z.enum([qrRideCoupon, firstRideCoupon, legacyFirstRideCoupon]),
    ride: regularRideSchema,
  }),
  z.object({
    kind: z.literal("enquiry"),
    source: z.literal(qrRideSource),
    coupon: z.enum([qrRideCoupon, firstRideCoupon, legacyFirstRideCoupon]),
    ride: rideEnquirySchema,
  }),
]);

export const submitQrRide = createServerFn({ method: "POST" })
  .validator((input: unknown) => qrRideSchema.parse(input))
  .handler(async ({ data }) => {
    const live = isFirstRideCoupon(data.coupon);
    const localDemo =
      import.meta.env.DEV &&
      process.env["SKYRUN_RELEASE_ENV"] === "local" &&
      process.env["SUPABASE_URL"] === "http://127.0.0.1:56341" &&
      process.env["QUOTE_EMAIL_MODE"] === "disabled" &&
      process.env["COMMUNICATION_EMAIL_MODE"] === "disabled" &&
      process.env["PUSH_MODE"] === "disabled";
    if (live ? process.env["SKYRUN_FIRST_RIDE_OFFER"] !== "1" : !localDemo) {
      throw new Error("This QR offer is unavailable.");
    }
    if (data.ride.website) return { ok: true, reference: "" };
    const { enforcePublicBudget } = await import("@/lib/public-budget.server");
    await enforcePublicBudget("ride");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const result = await supabaseAdmin.rpc(live ? "submit_first_ride_offer" : "submit_qr_ride", {
      _ride: { ...data.ride, email: data.ride.email.toLowerCase(), ...(live && { coupon: data.coupon }) },
      ...(data.kind === "enquiry" && { _subject: rideEnquirySubject(data.ride) }),
    });
    const response = z.object({ reference: z.string().min(1) }).safeParse(result.data);
    if (result.error || !response.success) {
      const { logSubmissionFailure } = await import("@/lib/submission-diagnostics.server");
      logSubmissionFailure(
        data.kind === "regular" ? "regular_ride" : "ride_enquiry",
        data.ride.submissionKey,
        result.error ?? { code: "MALFORMED" },
      );
      throw new Error("Could not save the QR ride request.");
    }
    return { ok: true, reference: response.data.reference };
  });
