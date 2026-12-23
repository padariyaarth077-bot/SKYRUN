import { firstRideCoupon, firstRideDiscountPercent, isFirstRideCoupon, qrRideSource } from "@/lib/qr-ride";

export function QrRideDetails({
  source,
  coupon,
  eligible,
  emailVerified,
}: {
  source: string | null;
  coupon: string | null;
  eligible?: boolean | null;
  emailVerified?: boolean;
}) {
  if (source !== qrRideSource || !coupon) return null;
  return (
    <dl className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
      <div>
        <dt className="font-semibold">Booking source</dt>
        <dd>Connect card QR</dd>
      </div>
      <div>
        <dt className="font-semibold">Coupon requested</dt>
        <dd>
          <code>{coupon}</code> ·{" "}
          {!isFirstRideCoupon(coupon)
            ? "Sample first-ride offer"
            : eligible
              ? `Eligible for ${firstRideDiscountPercent(coupon)}% off at review`
              : "First-ride offer unavailable"}
        </dd>
      </div>
      {coupon === firstRideCoupon && (
        <div>
          <dt className="font-semibold">Offer email verification</dt>
          <dd>{emailVerified ? "Verified email" : "No verification recorded"}</dd>
        </div>
      )}
    </dl>
  );
}
