export const qrRideSource = "connect-qr";
export const qrRideCoupon = "DEMO10";
export const firstRideCoupon = "SKYRUNFIRST20";
export const legacyFirstRideCoupon = "SKYRUNFIRST10";
export type FirstRideCoupon = typeof firstRideCoupon | typeof legacyFirstRideCoupon;

export function isFirstRideCoupon(value: unknown): value is FirstRideCoupon {
  return value === firstRideCoupon || value === legacyFirstRideCoupon;
}

export function firstRideDiscountPercent(coupon: string | null | undefined) {
  return coupon === legacyFirstRideCoupon ? 10 : 20;
}
export const firstRideOfferEnabled = import.meta.env["VITE_SKYRUN_FIRST_RIDE_OFFER"] === "1";

export function firstRidePrice(base: string, coupon: string | null | undefined) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(base) || Number(base) <= 0) return null;
  const cents = Math.round(Number(base) * 100);
  const discount = Math.floor((cents * firstRideDiscountPercent(coupon) + 50) / 100);
  return { discount: discount / 100, total: (cents - discount) / 100 };
}
