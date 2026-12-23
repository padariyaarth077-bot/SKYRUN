import { HeroCarousel } from "@/components/hero-carousel";
import {
  BookingProgress,
  BookingReview,
  RideStatusTrack,
  type BookingDemo,
  type BookingReviewSection,
  type RideRequestSummary,
} from "@/components/booking-journey";
import { ChatWidget } from "@/components/chat-widget";
import { submitRideEnquiry } from "@/lib/leads.functions";
import { BookingPlaceInput } from "@/components/booking-place-input";
import { FirstRideEmailVerification } from "@/components/first-ride-email-verification";
import { submitRegularRide } from "@/lib/regular-booking.functions";
import { submitQrRide } from "@/lib/qr-ride.functions";
import { firstRideCoupon, isFirstRideCoupon, qrRideCoupon, qrRideSource } from "@/lib/qr-ride";
import { regularCode, regularRideSchema } from "@/lib/regular-booking.shared";
import { chicagoToday, rideEnquirySchema } from "@/lib/ride-enquiry.shared";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Plane,
  BriefcaseBusiness,
  MapPin,
  Clock3,
  Route,
  CarFront,
  UserRound,
  NotebookPen,
  Check,
  CalendarDays,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand, SiteHeader, SiteFooter } from "@/components/site-chrome";
import { PublicFleet } from "@/components/public-fleet";
import chicagoImage from "@/assets/skyrun-chicago.jpg";
export { Brand };
import { VEHICLE_MODELS } from "@/lib/vehicle-images";
import { REGULAR_FLEET } from "@/lib/public-fleet";
import { trackLead } from "@/lib/meta-pixel";
import { AsYouType, parsePhoneNumber } from "libphonenumber-js/min";
import { Link } from "@tanstack/react-router";
export const faqs = [
  {
    question: "How do I request a Skyrun ride?",
    answer:
      "Share your trip details through our enquiry form or call the team directly. Your booking is confirmed after Skyrun agrees the arrangements with you.",
  },
  {
    question: "Do you provide airport transportation?",
    answer:
      "Skyrun accepts private chauffeur transfer requests to or from O’Hare (ORD) and Midway (MDW) in Chicago and nearby suburbs. Share your flight, pickup and luggage details so the team can confirm arrangements.",
  },
  {
    question: "Can I request hourly or corporate transportation?",
    answer:
      "Yes. Share your itinerary, stops and timing so the team can discuss a suitable arrangement for your day.",
  },
  {
    question: "Which vehicles are available?",
    answer:
      "Vehicle availability and suitability depend on the date and journey. Please describe your party and luggage needs when requesting a ride.",
  },
  {
    question: "What areas do you serve?",
    answer:
      "Plan your travel across Chicago and surrounding suburbs. Share your pickup and destination so our team can confirm your route.",
  },
  {
    question: "Is my booking confirmed when I submit the form?",
    answer:
      "No. The form sends an enquiry to Skyrun. The team must confirm availability and details with you directly.",
  },
];

export function BookingForm({
  compact = false,
  initialVehicle = "",
  guided = false,
  demo,
  initialCoupon,
  qrPreview = false,
  liveOffer = false,
}: {
  compact?: boolean;
  initialVehicle?: string;
  guided?: boolean;
  demo?: BookingDemo;
  initialCoupon?: string | undefined;
  qrPreview?: boolean;
  liveOffer?: boolean;
}) {
  const [status, setStatus] = useState("");
  const [supportCode, setSupportCode] = useState("");
  const [confirmation, setConfirmation] = useState<RideRequestSummary | null>(null);
  const [step, setStep] = useState(0);
  const [interactive, setInteractive] = useState(false);
  const [qrCouponApplied, setQrCouponApplied] = useState(false);
  const [review, setReview] = useState<BookingReviewSection[]>([]);
  const [reviewEmail, setReviewEmail] = useState("");
  const [offerProof, setOfferProof] = useState<{ email: string; token: string }>();
  const formRef = useRef<HTMLFormElement>(null);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const [selectedVehicle, setSelectedVehicle] = useState(initialVehicle);
  const [submitting, setSubmitting] = useState(false);
  const submissionKey = useRef<string | null>(null);
  const inFlight = useRef(false);
  const emailRequiredForOffer = liveOffer && initialCoupon === firstRideCoupon;
  const rememberOfferProof = useCallback((email: string, token: string) => {
    setOfferProof({ email, token });
  }, []);

  useEffect(() => setInteractive(true), []);

  function changeStep(next: number, field?: HTMLElement) {
    setStep(next);
    setStatus("");
    setSupportCode("");
    requestAnimationFrame(() => {
      if (field) {
        field.focus();
      } else {
        stepHeading.current?.focus({ preventScroll: true });
        formRef.current?.scrollIntoView?.({ block: "start", behavior: "instant" });
      }
    });
  }

  function fillSampleTrip() {
    const form = formRef.current;
    if (!form) return;
    const day = new Date(chicagoToday() + "T12:00:00Z");
    day.setUTCDate(day.getUTCDate() + 1);
    const fields = {
      pickup: "O’Hare International Airport (ORD)",
      dropoff: "Downtown Chicago",
      date: day.toISOString().slice(0, 10),
      timeHour: "2",
      timeMinute: "30",
      timePeriod: "PM",
      service: "Airport transfer",
      passengers: "2",
      luggageCount: "1–2 bags",
      name: qrPreview ? "Alex Morgan (QR demo)" : "Alex Morgan",
      phone: qrPreview ? "+13125550197" : "+13125550100",
      email: qrPreview ? "qr-demo@example.test" : "guest@example.com",
      ...(qrPreview && { notes: "Local QR walkthrough. Sample booking only." }),
    };
    for (const [name, value] of Object.entries(fields)) {
      const field = form.elements.namedItem(name);
      if (
        field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement ||
        field instanceof HTMLTextAreaElement
      )
        field.value = value;
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setStatus("");
    setSupportCode("");
    if (inFlight.current) return;
    const values = new FormData(form);
    if (guided && step < 3) {
      const fields = form.querySelectorAll<
        HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
      >(`[data-booking-step="${step}"] :is(input, select, textarea)`);
      for (const field of fields) {
        if (!field.reportValidity()) return;
      }
      if (step === 2) {
        setReview(reviewBooking(values));
        const email = String(values.get("email") ?? "").trim().toLowerCase();
        setReviewEmail(email);
        setOfferProof((proof) => proof?.email === email ? proof : undefined);
      }
      changeStep(step + 1);
      return;
    }
    if (qrPreview && !qrCouponApplied) {
      setStatus("Tap Apply on DEMO10 to include the sample offer with your request.");
      form.querySelector<HTMLInputElement>("#journey-coupon")?.focus();
      return;
    }
    const key = submissionKey.current ?? crypto.randomUUID();
    submissionKey.current = key;
    const payload = {
      data: {
        submissionKey: key,
        name: String(values.get("name") ?? ""),
        email: String(values.get("email") ?? ""),
        phone: String(values.get("phone") ?? ""),
        service: String(values.get("service") ?? ""),
        pickupLocation: String(values.get("pickup") ?? ""),
        dropoffLocation: String(values.get("dropoff") ?? ""),
        travelDate: String(values.get("date") ?? ""),
        pickupTime: toTwentyFourHourTime(
          String(values.get("timeHour") ?? ""),
          String(values.get("timeMinute") ?? ""),
          String(values.get("timePeriod") ?? ""),
        ),
        passengerCount: String(values.get("passengers") ?? ""),
        vehiclePreference: String(values.get("vehicle") ?? ""),
        notes: String(values.get("notes") ?? ""),
        website: String(values.get("website") ?? ""),
      },
    };
    const parsed = rideEnquirySchema.safeParse(payload.data);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const schemaField = String(issue?.path[0] ?? "");
      const formNames: Record<string, string> = {
        pickupLocation: "pickup",
        dropoffLocation: "dropoff",
        pickupTime: "timeHour",
        travelDate: "date",
        passengerCount: "passengers",
        vehiclePreference: "vehicle",
      };
      const field = form.elements.namedItem(formNames[schemaField] ?? schemaField);
      if (field instanceof HTMLElement) {
        const fieldStep = field.closest<HTMLElement>("[data-booking-step]")?.dataset["bookingStep"];
        if (guided && fieldStep !== undefined) changeStep(Number(fieldStep), field);
        else field.focus();
      }
      setStatus(
        `${fieldLabel(String(issue?.path[0] ?? "details"))}: ${issue?.message ?? "Please review this field."}`,
      );
      return;
    }
    const offerRequested = qrPreview || (liveOffer && qrCouponApplied);
    const email = parsed.data.email.trim().toLowerCase();
    const offerToken = offerProof?.email === email ? offerProof.token : undefined;
    if (offerRequested && emailRequiredForOffer && !offerToken) {
      setStatus("Verify your email to request 20% off, or continue without the offer.");
      return;
    }
    const offerHeaders = offerToken ? { headers: { "X-Skyrun-Offer-Session": offerToken } } : {};
    inFlight.current = true;
    setSubmitting(true);
    setStatus("Sending…");
    const categoryCode = regularCode(String(values.get("vehicle") ?? ""));
    const qr = { source: qrRideSource, coupon: liveOffer && isFirstRideCoupon(initialCoupon) ? initialCoupon : qrRideCoupon };
    let request: Promise<{
      ok: boolean;
      reference: string;
      offerEligible?: boolean | undefined;
      emailVerificationRequired?: boolean;
    }>;
    if (categoryCode) {
      const { vehiclePreference: _preference, ...trip } = parsed.data;
      const regular = regularRideSchema.safeParse({
        ...trip,
        categoryCode,
        luggageDetails: [
          String(values.get("luggageCount") ?? ""),
          String(values.get("luggageDetails") ?? "").trim(),
        ]
          .filter(Boolean)
          .join(" — "),
      });
      if (!regular.success) {
        inFlight.current = false;
        setSubmitting(false);
        const luggage = form.elements.namedItem("luggageCount");
        if (guided) changeStep(1, luggage instanceof HTMLElement ? luggage : undefined);
        setStatus("Please describe your luggage needs, including no luggage if applicable.");
        return;
      }
      request = demo
        ? Promise.resolve({ ok: true, reference: "SKY-DEMO-0" + demo.ride })
        : offerRequested
          ? submitQrRide({ data: { ...qr, kind: "regular", ride: regular.data }, ...offerHeaders })
          : submitRegularRide({ data: regular.data });
    } else {
      request = demo
        ? Promise.resolve({ ok: true, reference: "SKY-DEMO-0" + demo.ride })
        : offerRequested
          ? submitQrRide({ data: { ...qr, kind: "enquiry", ride: parsed.data }, ...offerHeaders })
          : submitRideEnquiry({ data: parsed.data });
    }
    request
      .then((r) => {
        if (r.emailVerificationRequired) {
          setOfferProof(undefined);
          setStatus("Verify the email on this booking to request the offer.");
          return;
        }
        if (!r.ok || !r.reference) throw new Error("Missing confirmation");
        setStatus("");
        const summary = {
          reference: r.reference,
          pickup: parsed.data.pickupLocation,
          dropoff: parsed.data.dropoffLocation,
          date: parsed.data.travelDate,
          time: displayTime(parsed.data.pickupTime),
          passengers: String(parsed.data.passengerCount),
          vehicle: parsed.data.vehiclePreference || "No preference",
          offerUnavailable: r.offerEligible === false,
        };
        if (demo) demo.onRequest(summary);
        else {
          setConfirmation(summary);
          if (!qrPreview) trackLead(r.reference);
        }
        submissionKey.current = null;
        setQrCouponApplied(false);
        setOfferProof(undefined);
        form.reset();
        setSelectedVehicle(initialVehicle);
      })
      .catch(() => {
        setSupportCode(key.slice(0, 8).toUpperCase());
        setStatus(
          "We couldn’t save your request. Your details are still here—please try again, or call the Skyrun team for help.",
        );
      })
      .finally(() => {
        inFlight.current = false;
        setSubmitting(false);
      });
  }

  if (confirmation) {
    return (
      <section
        className={guided ? "booking-journey-panel booking-confirmation" : "booking-confirmation"}
        role="status"
        aria-live="polite"
      >
        <div className="booking-success-mark" aria-hidden="true">
          <svg viewBox="0 0 52 52" focusable="false">
            <path d="m14 27 8 8 17-18" />
          </svg>
        </div>
        <p className="booking-form-kicker">SKYRUN LIMO · REQUEST RECEIVED</p>
        <h2>Your Ride Request Has Been Received</h2>
        <p className="booking-confirmation-copy">
          Thank you for choosing Skyrun Limo. Our team will review your request and contact you with
          the next steps.
        </p>
        {confirmation.offerUnavailable && (
          <p className="booking-confirmation-note">
            The 20% first-ride discount is unavailable for this request. The SkyRun team will review
            your trip at the regular rate.
          </p>
        )}
        <div className="booking-confirmation-summary">
          <p>
            <strong>Enquiry reference</strong>
            <span>{confirmation.reference}</span>
          </p>
          <p>
            <strong>Pickup</strong>
            <span>{confirmation.pickup}</span>
          </p>
          <p>
            <strong>Drop-off</strong>
            <span>{confirmation.dropoff}</span>
          </p>
          <p>
            <strong>Date &amp; time</strong>
            <span>
              {confirmation.date} · {confirmation.time} Chicago time
            </span>
          </p>
          <p>
            <strong>Party &amp; vehicle</strong>
            <span>
              {confirmation.passengers} passengers · {confirmation.vehicle}
            </span>
          </p>
        </div>
        <p className="booking-confirmation-note">
          Your ride is not confirmed until the Skyrun team confirms availability and arrangements.
        </p>
        {guided && <RideStatusTrack step={0} />}
        <div className="booking-confirmation-actions">
          <Button asChild className="button-gold">
            <a href="/">
              Back to Home <ArrowRight aria-hidden="true" />
            </a>
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setConfirmation(null);
              if (guided) changeStep(0);
            }}
          >
            Book Another Ride
          </Button>
          {guided && (
            <Button asChild variant="outline">
              <a href="/rewards">My Rewards</a>
            </Button>
          )}
        </div>
      </section>
    );
  }

  return (
    <form
      className={`booking-form${compact ? " booking-form-compact" : ""}${guided ? " booking-journey-panel journey-form" : ""}`}
      ref={formRef}
      onSubmit={handleSubmit}
      method="post"
      noValidate={guided}
      aria-busy={submitting}
    >
      <input
        name="website"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="hidden"
      />
      {guided ? (
        <>
          <BookingProgress step={step} />
          <header className="journey-step-heading">
            <h2 ref={stepHeading} tabIndex={-1}>
              {
                [
                  "Set your route",
                  "Plan your ride",
                  "How can we reach you?",
                  "Review your ride",
                ][step]
              }
            </h2>
            <p>
              {
                [
                  "Choose your pickup and destination.",
                  "Set your Chicago pickup time and vehicle preferences.",
                  "SkyRun will use these details to follow up about your ride.",
                  "Check your trip and contact details before sending.",
                ][step]
              }
            </p>
          </header>
        </>
      ) : (
        <header className="booking-form-heading">
          <p className="booking-form-kicker">YOUR JOURNEY DETAILS</p>
          <h2>Tell us what you have in mind.</h2>
          <p>
            Share the essentials. Our Chicago team will review your request and follow up to confirm
            availability and next steps.
          </p>
        </header>
      )}

      <section className="booking-form-group" aria-label="Your journey" hidden={guided && step > 1}>
        {!guided && (
          <h3 id="booking-journey-heading">
            <span>01</span>
            <Route aria-hidden="true" /> Your journey
          </h3>
        )}
        <div
          className="form-grid journey-route-fields"
          data-booking-step="0"
          hidden={guided && step !== 0}
        >
          {guided ? (
            <>
              <BookingPlaceInput name="pickup" label="Pickup" />
              <BookingPlaceInput name="dropoff" label="Drop" />
            </>
          ) : (
            <>
              <label className="form-span-two">
                <span>Pickup location</span>
                <input
                  name="pickup"
                  autoComplete="street-address"
                  list="skyrun-locations"
                  placeholder="Address, airport, hotel, or landmark"
                  required
                  maxLength={300}
                />
              </label>
              <label className="form-span-two">
                <span>Drop-off location</span>
                <input
                  name="dropoff"
                  list="skyrun-locations"
                  placeholder="Address, airport, hotel, or landmark"
                  required
                  maxLength={300}
                />
              </label>
              <datalist className="hidden" id="skyrun-locations">
                <option value="O’Hare International Airport (ORD)" />
                <option value="Chicago Midway International Airport (MDW)" />
                <option value="Chicago, IL" />
                <option value="Schaumburg, IL" />
                <option value="Naperville, IL" />
                <option value="Evanston, IL" />
                <option value="Arlington Heights, IL" />
              </datalist>
            </>
          )}
          {(demo || qrPreview) && (
            <button className="journey-text-button" type="button" disabled={!interactive} onClick={fillSampleTrip}>
              Use sample trip
            </button>
          )}
        </div>
        <div hidden={guided && step !== 1} data-booking-step="1">
          <div className="form-grid journey-time-fields">
            <label>
              <span>Pickup date · Chicago</span>
              <input name="date" type="date" min={chicagoToday()} required />
            </label>
            <div className="booking-time-field" role="group" aria-labelledby="booking-time-label">
              <span id="booking-time-label">Pickup time · Chicago</span>
              <div className="booking-time-selects">
                <label className="sr-only" htmlFor="booking-time-hour">
                  Hour
                </label>
                <select id="booking-time-hour" name="timeHour" defaultValue="" required>
                  <option value="" disabled>
                    Hour
                  </option>
                  {Array.from({ length: 12 }, (_, index) => String(index + 1)).map((hour) => (
                    <option key={hour}>{hour}</option>
                  ))}
                </select>
                <span aria-hidden="true">:</span>
                <label className="sr-only" htmlFor="booking-time-minute">
                  Minute
                </label>
                <select id="booking-time-minute" name="timeMinute" defaultValue="" required>
                  <option value="" disabled>
                    Min
                  </option>
                  {Array.from({ length: 60 }, (_, minute) => String(minute).padStart(2, "0")).map(
                    (minute) => (
                      <option key={minute}>{minute}</option>
                    ),
                  )}
                </select>
                <label className="sr-only" htmlFor="booking-time-period">
                  AM or PM
                </label>
                <select id="booking-time-period" name="timePeriod" defaultValue="" required>
                  <option value="" disabled>
                    AM/PM
                  </option>
                  <option>AM</option>
                  <option>PM</option>
                </select>
              </div>
            </div>
          </div>
          <p className="booking-form-helper">
            <Clock aria-hidden="true" /> All pickup times are interpreted as Chicago local time.
          </p>
        </div>
      </section>

      <section
        className="booking-form-group"
        aria-labelledby="booking-service-heading"
        data-booking-step="1"
        hidden={guided && step !== 1}
      >
        <h3 id="booking-service-heading">
          {!guided && <span>02</span>}
          <CarFront aria-hidden="true" /> Service &amp; vehicle
        </h3>
        <div className="form-grid">
          <label>
            <span>Service type</span>
            <select name="service" defaultValue="" required>
              <option value="" disabled>
                Select a service
              </option>
              <option>Airport transfer</option>
              <option>Corporate transportation</option>
              <option>Hourly chauffeur</option>
              <option>Point-to-point</option>
              <option>Special occasion</option>
              <option>Event transportation</option>
              <option>Other</option>
            </select>
          </label>
          <label>
            <span>Vehicle preference</span>
            <select
              name="vehicle"
              defaultValue={initialVehicle}
              onChange={(event) => setSelectedVehicle(event.target.value)}
            >
              <option value="">No preference</option>
              <optgroup label="Regular Fleet — category request">
                {REGULAR_FLEET.map((entry) => (
                  <option key={entry.name}>{entry.name}</option>
                ))}
              </optgroup>
              <optgroup label="Special Fleet — availability and approval required">
                {VEHICLE_MODELS.map((model) => (
                  <option key={model.name}>{model.name}</option>
                ))}
              </optgroup>
            </select>
          </label>
          <label>
            <span>Passengers</span>
            <input
              name="passengers"
              type="number"
              min="1"
              max="99"
              step="1"
              inputMode="numeric"
              placeholder="Number of passengers"
              required
            />
          </label>
          {regularCode(selectedVehicle) && (
            <>
              <label>
                <span>Luggage quantity</span>
                <select name="luggageCount" defaultValue="" required>
                  <option value="" disabled>
                    Select quantity
                  </option>
                  <option>No luggage</option>
                  <option>1–2 bags</option>
                  <option>3–4 bags</option>
                  <option>5 or more bags</option>
                </select>
              </label>
              <label className="form-span-two">
                <span>
                  Luggage notes <small className="booking-optional">Optional</small>
                </span>
                <input
                  name="luggageDetails"
                  maxLength={450}
                  placeholder="Bag size, mobility equipment, or other details"
                />
              </label>
              <p className="form-span-two booking-form-helper">
                Regular ride requests are reviewed by the Skyrun team. Price and vehicle
                availability require approval; no payment is requested here.
              </p>
            </>
          )}
        </div>
      </section>

      <section
        className="booking-form-group"
        aria-label="Contact details"
        data-booking-step="2"
        hidden={guided && step !== 2}
      >
        {!guided && (
          <h3 id="booking-contact-heading">
            <span>03</span>
            <UserRound aria-hidden="true" /> Contact details
          </h3>
        )}
        <div className="form-grid">
          <label>
            <span>Full name</span>
            <input
              name="name"
              autoComplete="name"
              placeholder="Your name"
              required
              maxLength={120}
            />
          </label>
          <label>
            <span>Phone number</span>
            <input
              name="phone"
              autoComplete="tel"
              type="tel"
              inputMode="tel"
              placeholder="US number or + country code"
              required
              maxLength={40}
              onBlur={(event) => {
                const value = event.currentTarget.value.trim();
                if (!value) return;
                try {
                  const parsedPhone = parsePhoneNumber(value, "US");
                  event.currentTarget.value =
                    parsedPhone.country === "US"
                      ? parsedPhone.formatNational()
                      : new AsYouType().input(value);
                } catch {
                  /* Keep the customer's input so they can correct it. */
                }
              }}
            />
            <small>
              US numbers are formatted as you leave the field. International numbers may start with
              + and a country code.
            </small>
          </label>
          <label>
            <span>Email address</span>
            <input
              name="email"
              autoComplete="email"
              type="email"
              placeholder="you@example.com"
              required
              maxLength={200}
            />
          </label>
        </div>
      </section>

      <section
        className="booking-form-group"
        aria-labelledby="booking-notes-heading"
        data-booking-step="2"
        hidden={guided && step !== 2}
      >
        <h3 id="booking-notes-heading">
          {!guided && <span>04</span>}
          <NotebookPen aria-hidden="true" /> Additional requests
        </h3>
        <label className="booking-notes-field">
          <span>
            Notes <small className="booking-optional">Optional · up to 2,000 characters</small>
          </span>
          <textarea
            name="notes"
            rows={4}
            maxLength={2000}
            placeholder="Stops, luggage, flight details, accessibility needs, or anything else we should know."
          />
        </label>
      </section>
      {guided && (
        <section aria-label="Trip review" hidden={step !== 3}>
          <BookingReview
            sections={review}
            onEdit={changeStep}
            demoRide={demo?.ride}
            initialCoupon={initialCoupon}
            onCouponApply={qrPreview || liveOffer ? setQrCouponApplied : undefined}
            liveOffer={liveOffer}
            emailVerification={emailRequiredForOffer && reviewEmail ? (
              <FirstRideEmailVerification
                key={reviewEmail}
                email={reviewEmail}
                verified={offerProof?.email === reviewEmail}
                onVerified={rememberOfferProof}
              />
            ) : null}
          />
        </section>
      )}

      <div className={guided ? "journey-form-actions" : "form-submit-row"}>
        {guided && step > 0 && (
          <Button
            variant="outline"
            type="button"
            disabled={submitting}
            onClick={() => changeStep(step - 1)}
          >
            Back
          </Button>
        )}
        <Button
          className={guided ? "journey-primary" : "button-gold"}
          key={guided && step < 3 ? "continue" : "send-request"}
          type="submit"
          disabled={submitting || (guided && !interactive)}
        >
          {submitting ? "Sending request…" : guided && step < 3 ? "Continue" : "Send ride request"}{" "}
          <ArrowRight aria-hidden="true" />
        </Button>
        {status && !submitting && !guided && (
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.form?.reset();
              submissionKey.current = null;
              setSelectedVehicle(initialVehicle);
              setStatus("");
              setSupportCode("");
            }}
          >
            Start a new enquiry
          </button>
        )}
        {!guided && (
          <p>
            Sent securely to the Skyrun team. Availability and ride details are confirmed directly.
          </p>
        )}
      </div>
      {status && (
        <p className="form-status" role="alert" aria-live="assertive">
          {status}
          {supportCode && (
            <span className="booking-support-code"> Support code: {supportCode}</span>
          )}
        </p>
      )}
    </form>
  );
}

function reviewBooking(values: FormData): BookingReviewSection[] {
  const field = (name: string) => String(values.get(name) ?? "").trim();
  const time = [field("timeHour") + ":" + field("timeMinute"), field("timePeriod")].join(" ");
  return [
    { title: "Route", lines: [field("pickup") + " → " + field("dropoff")] },
    {
      title: "Ride details",
      lines: [
        field("date") + " · " + time + " Chicago time",
        field("service") +
          " · " +
          field("passengers") +
          " passenger(s) · " +
          (field("vehicle") || "No vehicle preference"),
        [field("luggageCount"), field("luggageDetails")].filter(Boolean).join(" · "),
      ],
    },
    {
      title: "Contact",
      lines: [field("name"), field("email") + " · " + field("phone"), field("notes")],
    },
  ];
}

function toTwentyFourHourTime(hour: string, minute: string, period: string) {
  if (!hour || !minute || !period) return "";
  const numericHour = (Number(hour) % 12) + (period === "PM" ? 12 : 0);
  return `${String(numericHour).padStart(2, "0")}:${minute}`;
}

function displayTime(time: string) {
  const hour = Number(time.slice(0, 2));
  const minute = Number(time.slice(3, 5));
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

function fieldLabel(field: string) {
  return (
    (
      {
        pickupLocation: "Pickup location",
        dropoffLocation: "Drop-off location",
        travelDate: "Pickup date",
        pickupTime: "Pickup time",
        phone: "Phone number",
      } as Record<string, string>
    )[field] ?? "Request details"
  );
}

export function HomePage() {
  const services = [
    {
      title: "Airport transfers",
      copy: "Your next arrival, thoughtfully arranged. O’Hare, Midway and your onward journey.",
      to: "/airport-transfer",
      Icon: Plane,
      image: "/vehicle-images/cadillac-escalade-esv-2.jpg",
    },
    {
      title: "Corporate travel",
      copy: "From the first meeting to the last stop. Share your itinerary with our team.",
      to: "/corporate-transportation",
      Icon: BriefcaseBusiness,
      image: "/vehicle-images/mercedes-benz-sprinter-executive-van.jpg",
    },
    {
      title: "Hourly & city rides",
      copy: "One destination or a day of possibilities. Plan a journey around your schedule.",
      to: "/book",
      Icon: Clock3,
      image: "/vehicle-images/chevrolet-suburban.jpg",
    },
    {
      title: "Special occasions",
      copy: "Make the arrival part of the occasion. Explore a vehicle for your celebration.",
      to: "/occasions",
      Icon: MapPin,
      image: "/vehicle-images/rolls-royce-ghost.jpg",
    },
  ];
  return (
    <div className="public-site public-home">
      <SiteHeader overlay />
      <main id="main-content">
        <section className="mobility-hero">
          <HeroCarousel />
          <div className="journey-shade" />
          <div className="page-width mobility-hero-grid">
            <div className="journey-intro">
              <p className="hero-eyebrow">
                <span /> PRIVATE CHAUFFEUR SERVICE · CHICAGO
              </p>
              <h1>
                Exceptional
                <br />
                <em>Journeys.</em>
                <br />
                Distinguished Arrivals.
              </h1>
              <span className="editorial-rule" />
              <p className="hero-summary">
                Premium chauffeur transportation for airport arrivals, business travel and special
                occasions across Chicago and surrounding suburbs.
              </p>
              <div className="hero-promises">
                <span>
                  <Plane size={16} /> Airport transfers
                </span>
                <span>
                  <BriefcaseBusiness size={16} /> Business travel
                </span>
                <span>
                  <MapPin size={16} /> Chicago & suburbs
                </span>
              </div>
            </div>
            <div className="journey-panel">
              <p className="mobility-kicker">EVERY JOURNEY STARTS SOMEWHERE</p>
              <h2>
                Where will you
                <br />
                go next?
              </h2>
              <div className="journey-options">
                {services.map(({ title, to, Icon }) => (
                  <Link to={to} key={title}>
                    <span className="journey-option-icon">
                      <Icon size={20} />
                    </span>
                    <span>{title}</span>
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </Link>
                ))}
              </div>
              <Link className="primary-action" to="/book">
                Request your ride <ArrowRight size={18} aria-hidden="true" />
              </Link>
              <p className="journey-panel-note">
                A personal enquiry. Details confirmed by our team.
              </p>
            </div>
          </div>
          <div className="page-width hero-bottom">
            <span>YOUR CITY. YOUR OCCASION. YOUR SKYRUN.</span>
            <a href="#services">
              Explore the experience <ArrowRight size={16} />
            </a>
          </div>
        </section>
        <section className="page-width mobility-section experience-section" id="services">
          <div className="centered-title">
            <p className="mobility-kicker">THOUGHTFUL TRAVEL, FROM THE START</p>
            <h2>
              A little more care.
              <br />A different kind of journey.
            </h2>
            <span className="editorial-rule" />
            <p>
              Private transportation for the plans that matter, across Chicago and surrounding
              suburbs.
            </p>
          </div>
          <div className="mobility-services">
            {services.map(({ title, copy, to, Icon, image }) => (
              <Link to={to} key={title} className="experience-card">
                <div className="experience-photo">
                  <img src={image} alt="" loading="lazy" width="640" height="480" />
                  <span>
                    <Icon size={21} />
                  </span>
                </div>
                <div className="experience-card-body">
                  <h3>{title}</h3>
                  <p>{copy}</p>
                  <span className="service-card-link">
                    Explore service <ArrowUpRight size={17} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </section>
        <section className="personal-service">
          <div className="page-width personal-service-inner">
            <div>
              <p className="mobility-kicker">THE SKYRUN APPROACH</p>
              <h2>
                Personal service.
                <br />
                From people you can reach.
              </h2>
            </div>
            <div>
              <p>
                Tell us where you’re headed and what matters for your trip. Speak directly with the
                Skyrun team about your route, vehicle preference and arrangements.
              </p>
              <a href="tel:+12246192024" className="plain-link">
                Talk to Vrund · 224-619-2024 <ArrowUpRight size={17} />
              </a>
            </div>
          </div>
        </section>
        <PublicFleet preview />
        <section className="page-width mobility-section destination-grid">
          <figure className="editorial-photo">
            <div className="editorial-photo-frame">
              <img
                src="/vehicle-images/cadillac-escalade-esv-2.jpg"
                alt="Cadillac Escalade ESV exterior"
                loading="lazy"
                width="515"
                height="388"
              />
            </div>
            <figcaption>FOR THE ARRIVAL. AND EVERYTHING AFTER.</figcaption>
          </figure>
          <div>
            <p className="mobility-kicker">AIRPORT & BUSINESS TRAVEL</p>
            <h2>
              From touchdown
              <br />
              to what’s next.
            </h2>
            <span className="editorial-rule" />
            <p>
              Plan an O’Hare or Midway transfer, a client pickup or a day of meetings. Share your
              flight details, itinerary and luggage needs. We’ll confirm the arrangements with you.
            </p>
            <div className="airport-tags">
              <span>O’Hare · ORD</span>
              <span>Midway · MDW</span>
              <span>Chicago & suburbs</span>
            </div>
            <Link className="primary-action" to="/airport-transfer">
              Plan an airport ride <ArrowUpRight size={18} />
            </Link>
          </div>
        </section>
        <section className="about-journey">
          <img src={chicagoImage} alt="" loading="lazy" />
          <div className="page-width">
            <p className="mobility-kicker">CHICAGO. OUR POINT OF DEPARTURE.</p>
            <h2>
              Meet the people
              <br />
              behind your journey.
            </h2>
            <p>
              <strong>Skyrun Limo LLC</strong> is led by <strong>Vrund Patel</strong> and{" "}
              <strong>Nisharg Patel</strong>. From everyday plans to special occasions, start a
              conversation with the people arranging your ride.
            </p>
            <Link className="secondary-action" to="/about">
              Get to know Skyrun <ArrowUpRight size={18} />
            </Link>
          </div>
        </section>
        <section className="page-width mobility-section home-faq">
          <div>
            <p className="mobility-kicker">BEFORE YOU GO</p>
            <h2>
              A few things
              <br />
              worth knowing.
            </h2>
            <Link to="/faq" className="plain-link">
              All questions <ArrowUpRight size={17} />
            </Link>
          </div>
          <div className="faq-list">
            {faqs.slice(0, 4).map((faq) => (
              <details name="skyrun-faq" key={faq.question}>
                <summary>
                  {faq.question}
                  <span aria-hidden="true">+</span>
                </summary>
                <p>{faq.answer}</p>
              </details>
            ))}
          </div>
        </section>
        <section className="request-section" id="ride-request">
          <div className="page-width mobility-section request-layout">
            <div>
              <p className="mobility-kicker">LET’S PLAN SOMETHING</p>
              <h2>
                Tell us where.
                <br />
                We’ll take it
                <br />
                from here.
              </h2>
              <span className="editorial-rule" />
              <p>
                Your route, your timing, your preferences. Send an enquiry and our team will be in
                touch to confirm your quote and arrangements.
              </p>
              <a className="plain-link" href="tel:+12246192024">
                Prefer a conversation? Call us <ArrowUpRight size={17} />
              </a>
              <div className="enquiry-steps">
                <span>01 · Share your plans</span>
                <span>02 · Receive your quote</span>
                <span>03 · Confirm with our team</span>
              </div>
            </div>
            <div className="request-card">
              <p className="mobility-kicker">YOUR NEXT JOURNEY</p>
              <h3>Request a ride</h3>
              <BookingForm />
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
      <ChatWidget />
    </div>
  );
}
