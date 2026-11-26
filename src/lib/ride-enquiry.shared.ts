import { z } from "zod";
import { isValidPhoneNumber, parsePhoneNumber } from "libphonenumber-js/min";

const chicagoDateTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function chicagoParts(date: Date) {
  const parts = chicagoDateTime.formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: value("year"),
    month: value("month"),
    day: value("day"),
    hour: value("hour"),
    minute: value("minute"),
  };
}

export function chicagoToday(now = new Date()) {
  const { year, month, day } = chicagoParts(now);
  return `${year}-${month}-${day}`;
}

export function validFutureChicagoPickup(date: string, time: string, now = new Date()) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return false;
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const wallTime = Date.UTC(year, month - 1, day, hour, minute);
  const matches = [wallTime + 5 * 60 * 60_000, wallTime + 6 * 60 * 60_000].filter((instant) => {
    const parts = chicagoParts(new Date(instant));
    return (
      `${parts.year}-${parts.month}-${parts.day}` === date &&
      `${parts.hour}:${parts.minute}` === time
    );
  });
  if (matches.length !== 1) return false;
  const current = chicagoParts(now);
  const currentDate = `${current.year}-${current.month}-${current.day}`;
  return date > currentDate || (date === currentDate && time > `${current.hour}:${current.minute}`);
}

const service = z.enum([
  "Airport transfer",
  "Corporate transportation",
  "Hourly chauffeur",
  "Point-to-point",
  "Special occasion",
  "Event transportation",
  "Other",
]);

export const rideEnquiryFields = z.object({
  submissionKey: z.string().uuid(),
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(200),
  phone: z
    .string()
    .trim()
    .max(40)
    .refine((value) => isValidPhoneNumber(value, "US"), "Enter a valid phone number")
    .transform((value) => parsePhoneNumber(value, "US").number),
  service,
  pickupLocation: z.string().trim().min(1).max(300),
  dropoffLocation: z.string().trim().min(1).max(300),
  travelDate: z
    .string()
    .date()
    .refine((date) => date >= chicagoToday(), "Choose today or a future date"),
  pickupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  passengerCount: z.union([z.string(), z.number()]).pipe(z.coerce.number().int().min(1).max(99)),
  vehiclePreference: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(2000).optional(),
  website: z.string().max(0).optional(),
});

export function validateRideRouteAndTime(
  ride: Pick<
    z.infer<typeof rideEnquiryFields>,
    "service" | "pickupLocation" | "dropoffLocation" | "travelDate" | "pickupTime"
  >,
  context: z.RefinementCtx,
) {
  if (!validFutureChicagoPickup(ride.travelDate, ride.pickupTime)) {
    context.addIssue({
      code: "custom",
      path: ["pickupTime"],
      message: "Choose a future Chicago pickup time that exists on the calendar",
    });
  }
  if (
    ride.service !== "Hourly chauffeur" &&
    ride.pickupLocation.trim().toLocaleLowerCase() ===
      ride.dropoffLocation.trim().toLocaleLowerCase()
  ) {
    context.addIssue({
      code: "custom",
      path: ["dropoffLocation"],
      message: "Pickup and drop-off must be different for this service",
    });
  }
}

export const rideEnquirySchema = rideEnquiryFields.superRefine(validateRideRouteAndTime);

export type RideEnquiry = z.infer<typeof rideEnquirySchema>;

export function rideEnquirySubject(enquiry: RideEnquiry) {
  return `Ride request — ${enquiry.name}`;
}
