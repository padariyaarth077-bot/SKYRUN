import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  CarFront,
  Check,
  CircleHelp,
  Gift,
  MapPin,
  Radar,
  Ticket,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { firstRideCoupon, firstRideDiscountPercent, isFirstRideCoupon, qrRideCoupon } from "@/lib/qr-ride";

export const bookingSteps = ["Route", "Ride details", "Contact", "Review"] as const;
export const demoCoupon = qrRideCoupon;
const demoFare = 120;

export type RideRequestSummary = {
  reference: string;
  pickup: string;
  dropoff: string;
  date: string;
  time: string;
  passengers: string;
  vehicle: string;
  offerUnavailable?: boolean;
};

export type BookingDemo = {
  ride: number;
  onRequest: (request: RideRequestSummary) => void;
};

export function RewardsTrack({
  completed,
  unlocked,
}: {
  completed: number;
  unlocked: boolean;
}) {
  const position = (n: number) => Math.max(0, ((n - 0.5) / 6) * 100) + "%";
  const trackStyle = {
    "--rewards-progress": position(completed),
    "--rewards-previous": position(completed - 1),
  } as CSSProperties;
  return (
    <div className="journey-rewards-track" style={trackStyle}>
      {completed > 0 && (
        <span className="journey-rewards-car" aria-hidden="true">
          <CarFront />
        </span>
      )}
      <ol aria-label="Rewards progress">
        {Array.from({ length: 6 }, (_, index) => {
          const done = index < completed;
          const free = index === 5;
          return (
            <li key={index} data-done={done} data-unlocked={unlocked && free}>
              <span aria-hidden="true">{done ? <Check /> : free ? <Gift /> : index + 1}</span>
              <span>
                Ride {index + 1}
                <span className="sr-only">
                  {done ? ", completed" : free && unlocked ? ", free ride unlocked" : ""}
                </span>
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function FreeRideReveal() {
  return (
    <div className="journey-unlocked">
      <div className="journey-sparks" aria-hidden="true">
        {Array.from({ length: 10 }, (_, index) => (
          <i key={index} style={{ "--spark": index } as CSSProperties} />
        ))}
      </div>
      <Gift aria-hidden="true" /> Free ride unlocked
    </div>
  );
}

export function BookingProgress({ step }: { step: number }) {
  return (
    <nav className="journey-progress" aria-label="Booking progress">
      <ol>
        {bookingSteps.map((label, index) => (
          <li
            key={label}
            aria-current={index === step ? "step" : undefined}
            data-reached={index <= step}
          >
            <span>{index + 1}</span>
            <strong>{label}</strong>
          </li>
        ))}
      </ol>
      <div className="journey-progress-track" aria-hidden="true">
        <span style={{ width: (step + 1) * 25 + "%" }} />
      </div>
    </nav>
  );
}

export type BookingReviewSection = { title: string; lines: string[] };

export function formatDemoFare(amount: number) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);
}

function demoQuote(ride: number, couponApplied: boolean) {
  if (ride === 6) return { discount: demoFare, label: "Free sixth ride" };
  if (ride > 1) return { discount: demoFare * 0.05, label: "Member discount · 5%" };
  if (couponApplied) return { discount: demoFare * 0.1, label: "DEMO10 · 10% off" };
  return { discount: 0, label: "" };
}

export function BookingReview({
  sections,
  onEdit,
  demoRide,
  initialCoupon = "",
  onCouponApply,
  liveOffer = false,
  emailVerification,
}: {
  sections: BookingReviewSection[];
  onEdit: (step: number) => void;
  demoRide?: number | undefined;
  initialCoupon?: string | undefined;
  onCouponApply?: ((applied: boolean) => void) | undefined;
  liveOffer?: boolean;
  emailVerification?: ReactNode;
}) {
  const [coupon, setCoupon] = useState(initialCoupon);
  const [couponResult, setCouponResult] = useState<"empty" | "invalid" | "applied">("empty");

  const offerCode = isFirstRideCoupon(initialCoupon) ? initialCoupon : firstRideCoupon;
  const discountPercent = firstRideDiscountPercent(offerCode);

  function applyCoupon() {
    const applied = coupon.trim().toUpperCase() === (liveOffer ? offerCode : demoCoupon);
    setCouponResult(applied ? "applied" : "invalid");
    onCouponApply?.(applied);
  }

  const ride = onCouponApply ? 1 : demoRide;
  const quote = ride && !liveOffer ? demoQuote(ride, couponResult === "applied") : null;

  return (
    <div className="journey-review">
      <div className="journey-review-sections">
        {sections.map(({ title, lines }, index) => (
          <div className="journey-review-row" key={title}>
            <div>
              <h3>{title}</h3>
              {lines.filter(Boolean).map((line, lineIndex) => (
                <p key={lineIndex}>{line}</p>
              ))}
            </div>
            <button
              className="journey-text-button"
              aria-label={"Edit " + title}
              type="button"
              onClick={() => onEdit(index)}
            >
              Edit
            </button>
          </div>
        ))}
      </div>

      {ride === 1 && (
        <div className="journey-coupon">
          <label htmlFor="journey-coupon">Coupon code</label>
          <div>
            <input
              id="journey-coupon"
              value={coupon}
              autoCapitalize="characters"
              spellCheck={false}
              aria-describedby="journey-coupon-message"
              aria-invalid={couponResult === "invalid"}
              onChange={(event) => {
                setCoupon(event.target.value);
                setCouponResult("empty");
                onCouponApply?.(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  applyCoupon();
                }
              }}
            />
            <Button type="button" variant="outline" onClick={applyCoupon}>
              Apply
            </Button>
          </div>
          <p id="journey-coupon-message" role="status" data-result={couponResult}>
            {liveOffer
              ? couponResult === "applied"
                ? emailVerification
                  ? "20% first-ride offer"
                  : `${discountPercent}% first-ride offer requested. SkyRun checks eligibility and confirms your final fare.`
                : couponResult === "invalid"
                  ? `That code didn’t match. Try ${offerCode}.`
                  : `Apply ${offerCode} to request ${discountPercent}% off your eligible first ride.`
              : couponResult === "applied"
              ? onCouponApply ? "DEMO10 applied to the sample fare. SkyRun reviews the final price." : "DEMO10 applied. You saved 10%."
              : couponResult === "invalid"
                ? `That code didn’t match. Try ${demoCoupon}.`
                : `Use ${demoCoupon} to try the first-ride discount.`}
          </p>
          {couponResult === "applied" && emailVerification && (
            <>
              {emailVerification}
              <button
                className="journey-text-button journey-remove-offer"
                type="button"
                onClick={() => {
                  setCoupon("");
                  setCouponResult("empty");
                  onCouponApply?.(false);
                }}
              >
                Continue without the offer
              </button>
            </>
          )}
        </div>
      )}

      {quote && (
        <dl className="journey-quote" aria-label="Sample fare" aria-live="polite">
          <div>
            <dt>Sample fare</dt>
            <dd>{formatDemoFare(demoFare)}</dd>
          </div>
          {quote.discount > 0 && (
            <div>
              <dt>{quote.label}</dt>
              <dd>−{formatDemoFare(quote.discount)}</dd>
            </div>
          )}
          <div className="journey-total">
            <dt>Demo total</dt>
            <dd>{formatDemoFare(demoFare - quote.discount)}</dd>
          </div>
        </dl>
      )}
    </div>
  );
}

const rideStages = [
  { title: "Request received", detail: "Your trip details are with the SkyRun team." },
  {
    title: "Reviewing availability",
    detail: "SkyRun is checking the vehicle and pickup arrangements.",
  },
  { title: "Finding your chauffeur", detail: "Dispatch is looking for a chauffeur for your trip." },
  { title: "Chauffeur assigned", detail: "Your chauffeur and vehicle are ready for this booking." },
  { title: "On the way", detail: "Your chauffeur is heading to the pickup location." },
  { title: "Arrived", detail: "Your chauffeur is at the pickup location." },
  { title: "Completed", detail: "This ride now counts toward your SkyRun rewards." },
];

export function RideStatusTrack({ step }: { step: number }) {
  return (
    <ol className="ride-status-track" aria-label="Ride status">
      {rideStages.map(({ title }, index) => (
        <li
          key={title}
          aria-current={index === step ? "step" : undefined}
          data-complete={index < step}
        >
          <span aria-hidden="true">{index < step ? <Check /> : index + 1}</span>
          {title}
        </li>
      ))}
    </ol>
  );
}

export function BookingJourneyDemo({
  renderForm,
}: {
  renderForm: (demo: BookingDemo) => ReactNode;
}) {
  const [completed, setCompleted] = useState(0);
  const [step, setStep] = useState(0);
  const [request, setRequest] = useState<RideRequestSummary | null>(null);
  const [showRewards, setShowRewards] = useState(false);
  const panelHeading = useRef<HTMLHeadingElement>(null);
  const ride = Math.min(completed + 1, 6);

  useEffect(() => {
    if (!request && !showRewards) return;
    panelHeading.current?.focus({ preventScroll: true });
    panelHeading.current
      ?.closest(".booking-journey-panel")
      ?.scrollIntoView?.({ block: "start", behavior: "instant" });
  }, [request, showRewards]);

  if (showRewards) {
    const unlocked = completed === 5;
    const redeemed = completed === 6;

    return (
      <section className="booking-journey-panel journey-rewards" aria-labelledby="journey-rewards-title">
        <p className="journey-kicker">SkyRun Rewards</p>
        <h2 id="journey-rewards-title" ref={panelHeading} tabIndex={-1}>
          My Rewards
        </h2>
        <p className="journey-description">Membership active · guest@example.com</p>
        <div className="journey-rewards-card">
          <strong>
            {redeemed ? "Free sixth ride completed" : completed + " of 5 rides completed"}
          </strong>
          <p>
            {redeemed
              ? "Your free ride was used."
              : unlocked
                ? "Your next ride is on us."
                : 5 - completed + " more to unlock your free ride."}
          </p>
          <RewardsTrack completed={completed} unlocked={unlocked} />
          {unlocked && <FreeRideReveal />}
          {!unlocked && !redeemed && (
            <p className="journey-member-rate">
              <Ticket aria-hidden="true" /> Sample member benefit: 5% off rides 2–5
            </p>
          )}
        </div>
        <Button
          className="journey-primary"
          type="button"
          onClick={() => {
            if (redeemed) setCompleted(0);
            setRequest(null);
            setStep(0);
            setShowRewards(false);
          }}
        >
          {redeemed ? "Start demo again" : unlocked ? "Book my free ride" : "Book my next ride"}
          <ArrowRight aria-hidden="true" />
        </Button>
      </section>
    );
  }

  if (!request) {
    return renderForm({ ride, onRequest: setRequest });
  }

  const stage = rideStages[step]!;
  const last = step === rideStages.length - 1;
  return (
    <section className="booking-journey-panel journey-dispatch" aria-labelledby="journey-status-title">
      <div className="journey-current-status" role="status">
        <p className="journey-kicker">
          Ride {ride} · {request.reference}
        </p>
        <h2 id="journey-status-title" ref={panelHeading} tabIndex={-1}>
          {stage.title}
        </h2>
        <p className="journey-description">{stage.detail}</p>
      </div>
      <div className="journey-trip-summary">
        <MapPin aria-hidden="true" />
        <p>
          {request.pickup}
          <ArrowDown aria-hidden="true" />
          {request.dropoff}
        </p>
      </div>
      {step === 2 && (
        <div className="journey-searching">
          <span aria-hidden="true">
            <Radar />
          </span>
          <strong>Checking chauffeur availability</strong>
        </div>
      )}
      {step >= 3 && (
        <div className="journey-assignment">
          <img
            src="/vehicle-images/cadillac-escalade-esv-preview.jpg"
            alt="Sample black Cadillac Escalade"
          />
          <div>
            <p>Sample chauffeur</p>
            <strong>Jordan M.</strong>
            <p>Cadillac Escalade · SKY 024</p>
          </div>
        </div>
      )}
      <RideStatusTrack step={step} />
      <Button
        className="journey-primary"
        type="button"
        onClick={() => {
          if (last) {
            setCompleted((count) => count + 1);
            setShowRewards(true);
          } else {
            setStep((current) => Math.min(current + 1, rideStages.length - 1));
          }
        }}
      >
        {last ? "View My Rewards" : "Advance demo status"}
        <ArrowRight aria-hidden="true" />
      </Button>
    </section>
  );
}

export function BookingAside() {
  return (
    <aside className="journey-assurance">
      <CircleHelp aria-hidden="true" />
      <p>SkyRun reviews your request and confirms the ride directly.</p>
    </aside>
  );
}
