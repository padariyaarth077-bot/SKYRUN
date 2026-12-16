export const qrRideSource = "connect-qr";
export const qrRideCoupon = "DEMO10";
export const firstRideCoupon = "SKYRUNFIRST10";
export const firstRideOfferEnabled = import.meta.env["VITE_SKYRUN_FIRST_RIDE_OFFER"] === "1";

export function firstRidePrice(base: string) {
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(base) || Number(base) <= 0) return null;
  const cents = Math.round(Number(base) * 100);
  const discount = Math.floor((cents + 5) / 10);
  return { discount: discount / 100, total: (cents - discount) / 100 };
}
