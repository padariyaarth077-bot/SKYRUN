import { displayAdminReference } from "@/lib/admin-data";
import { useAdminRefresh } from "@/components/admin-realtime";
import { RegularApproval } from "@/components/regular-approval";
import { QrRideDetails } from "@/components/qr-ride-details";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AdminShell, Panel, StatusBadge } from "@/components/admin-shell";
import type { Database } from "@/integrations/supabase/types";
export const Route = createFileRoute("/_authenticated/admin/ride-request/$id")({
  head: () => ({
    meta: [{ title: "Ride request — Skyrun Admin" }, { name: "robots", content: "noindex" }],
  }),
  component: RideDetail,
});
type Ride = Database["public"]["Tables"]["ride_requests"]["Row"];
function RideDetail() {
  const { id } = Route.useParams();
  const [ride, setRide] = useState<Ride | null>(null),
    [customer, setCustomer] = useState<{
      id: string;
      full_name: string;
      email: string | null;
      phone: string | null;
    } | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(false);
  const load = useCallback(
    async (background = false) => {
      if (!background) setLoading(true);
      setError(false);
      setRide(null);
      setCustomer(null);
      try {
        const r = await supabase.from("ride_requests").select("*").eq("id", id).maybeSingle();
        if (r.error) throw r.error;
        if (!r.data) return;
        setRide(r.data);
        const c = await supabase
          .from("customers")
          .select("id,full_name,email,phone")
          .eq("id", r.data.customer_id)
          .maybeSingle();
        if (c.error) throw c.error;
        setCustomer(c.data);
      } catch {
        setError(true);
      } finally {
        setLoading(false);
      }
    },
    [id],
  );
  useAdminRefresh(["rides", "approvals"], () => load(true));
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <AdminShell
      title={
        ride
          ? displayAdminReference(ride.request_number, "Legacy ride request", ride.staff_reference)
          : "Ride request"
      }
    >
      <Link to="/admin/m/$module" params={{ module: "ride-requests" }} className="underline">
        ← Ride requests
      </Link>
      {loading ? (
        <p role="status">Loading ride request…</p>
      ) : error ? (
        <p role="alert">
          Could not load ride request. <button onClick={() => void load()}>Retry</button>
        </p>
      ) : !ride ? (
        <p>Ride request not found or unavailable.</p>
      ) : (
        <>
          <Panel title="Trip details">
            <div className="space-y-2 p-4">
              <StatusBadge status={ride.status} />
              <p>A ride request is an enquiry; it does not confirm a booking.</p>
              {customer && (
                <div>
                  <Link
                    to="/admin/customer/$id"
                    params={{ id: customer.id }}
                    className="block underline"
                  >
                    {customer.full_name}
                  </Link>
                  {customer.email && <p>{customer.email}</p>}
                  {customer.phone && <p>{customer.phone}</p>}
                </div>
              )}
              <QrRideDetails
                source={ride.intake_source}
                coupon={ride.coupon_code}
                eligible={ride.first_ride_offer_eligible}
                emailVerified={"offer_email_verified_at" in ride && typeof ride.offer_email_verified_at === "string"}
              />
              {ride.lead_id ? (
                <Link
                  to="/admin/leads/$id"
                  params={{ id: ride.lead_id }}
                  className="block underline"
                >
                  Open linked lead and activity
                </Link>
              ) : (
                <p>No lead linked to this request.</p>
              )}
              <p>Pickup: {ride.pickup_location}</p>
              <p>Drop-off: {ride.dropoff_location}</p>
              <p>
                Date: {ride.travel_date} · Time: {ride.pickup_time}
              </p>
              <p>
                Passengers: {ride.passenger_count} · Trip type: {ride.trip_type}
              </p>
              {ride.return_date && (
                <p>
                  Return: {ride.return_date} {ride.return_time}
                </p>
              )}
              {ride.hourly_duration && <p>Hours: {ride.hourly_duration}</p>}
              {ride.airport_code && (
                <p>
                  Airport: {ride.airport_code} {ride.airport_direction} · Flight{" "}
                  {ride.flight_number ?? "—"}
                </p>
              )}
              <p className="whitespace-pre-wrap">{ride.notes ?? "No trip notes supplied."}</p>
            </div>
          </Panel>
          <RegularApproval
            requestId={id}
            firstRideEligible={ride.first_ride_offer_eligible === true}
            firstRideCode={ride.coupon_code}
            onSaved={load}
          />
        </>
      )}
    </AdminShell>
  );
}
