import { createFileRoute } from "@tanstack/react-router";
import { CalendarClock, ShieldCheck } from "lucide-react";
import { BookingAside, BookingJourneyDemo, demoCoupon } from "@/components/booking-journey";
import { BookingForm } from "@/components/skyrun-site";
import { SiteFooter, SiteHeader } from "@/components/site-chrome";
import { fleetSelection } from "@/lib/public-fleet";
import { firstRideOfferEnabled, isFirstRideCoupon, qrRideSource, type FirstRideCoupon } from "@/lib/qr-ride";
import { publicSeo } from "@/lib/seo";
import "@/booking-journey.css";

export const Route = createFileRoute("/book")({
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    vehicle?: string;
    preview?: "journey" | "qr-admin";
    source?: typeof qrRideSource;
    coupon?: typeof demoCoupon | FirstRideCoupon;
  } => {
    const selection = fleetSelection(search["vehicle"]);
    const preview = import.meta.env.DEV && search["preview"] === "journey";
    const requestedCoupon = search["coupon"];
    const liveOffer =
      firstRideOfferEnabled &&
      search["source"] === qrRideSource &&
      isFirstRideCoupon(requestedCoupon);
    const qrPreview =
      import.meta.env.DEV &&
      search["preview"] === "qr-admin" &&
      search["source"] === qrRideSource &&
      search["coupon"] === demoCoupon;
    return {
      ...(selection && { vehicle: selection.vehicle }),
      ...(preview && { preview: "journey" as const }),
      ...(preview && search["coupon"] === demoCoupon && { coupon: demoCoupon }),
      ...(qrPreview && { preview: "qr-admin" as const, source: qrRideSource, coupon: demoCoupon }),
      ...(liveOffer && { source: qrRideSource, coupon: requestedCoupon }),
    };
  },
  head: () =>
    publicSeo(
      "/book",
      "Request a Chicago Chauffeur Ride | Skyrun Limo",
      "Send Skyrun your pickup, destination and travel details. The team reviews availability and confirms arrangements directly; submitting a request does not confirm a ride.",
    ),
  component: BookPage,
});

function BookPage() {
  const search = Route.useSearch();
  const { vehicle } = search;
  const preview = import.meta.env.DEV && search.preview === "journey";
  const qrPreview =
    import.meta.env.DEV &&
    search.preview === "qr-admin" &&
    search.source === qrRideSource &&
    search.coupon === demoCoupon;
  const coupon = preview && search.coupon === demoCoupon ? demoCoupon : undefined;
  const liveOffer =
    firstRideOfferEnabled && search.source === qrRideSource && isFirstRideCoupon(search.coupon);
  const selection = fleetSelection(vehicle);
  return (
    <div className="public-site booking-journey-page">
      <SiteHeader />
      <main id="main-content" className="journey-layout">
        <div className="booking-journey-intro">
          <img src="/vehicle-images/cadillac-escalade-esv-preview.jpg" alt="" />
          <div className="booking-journey-intro-copy">
            <p className="journey-kicker">SkyRun Limo · Chicago</p>
            <h1>{selection ? "Request " + selection.vehicle : "Plan your ride"}</h1>
            <p>
              {selection?.special
                ? "Request availability and a custom quote for this vehicle."
                : "Private chauffeur service for airport transfers, business travel, and special occasions."}
            </p>
            <div className="booking-journey-intro-facts">
              <span>
                <CalendarClock aria-hidden="true" /> Chicago pickup times
              </span>
              <span>
                <ShieldCheck aria-hidden="true" /> Confirmed by SkyRun
              </span>
            </div>
          </div>
        </div>
        <div className="journey-main">
          {preview && (
            <p className="journey-preview-note">Local preview · Sample bookings and rewards</p>
          )}
          {qrPreview && (
            <p className="journey-preview-note">Local CRM walkthrough · Use sample details</p>
          )}
          {preview ? (
            <BookingJourneyDemo
              key={coupon}
              renderForm={(demo) => (
                <BookingForm
                  key={vehicle}
                  initialVehicle={vehicle ?? ""}
                  guided
                  demo={demo}
                  initialCoupon={demo.ride === 1 ? coupon : undefined}
                />
              )}
            />
          ) : (
            <BookingForm
              key={qrPreview || liveOffer ? (search.coupon ?? "connect-qr") + "/" + (vehicle ?? "") : vehicle}
              initialVehicle={vehicle ?? (qrPreview ? "Regular Sedan" : "")}
              initialCoupon={qrPreview ? demoCoupon : liveOffer ? search.coupon : undefined}
              guided
              qrPreview={qrPreview}
              liveOffer={liveOffer}
            />
          )}
          <BookingAside />
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
