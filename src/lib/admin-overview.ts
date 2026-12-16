import { supabase } from "@/integrations/supabase/client";
import { ADMIN_PAGE_SIZE, readAll } from "@/lib/admin-data";
import { chicagoToday } from "@/lib/ride-enquiry.shared";

export const WEBSITE_LEAD_SOURCES = ["CONTACT_FORM", "RIDE_ENQUIRY", "CHATBOT"] as const;

export async function fetchDashboardLeads() {
  const recent = () =>
    supabase
      .from("leads")
      .select(
        "id,lead_number,staff_reference,status,source,subject,created_at,customers(full_name)",
      )
      .order("created_at", { ascending: false })
      .order("id")
      .limit(ADMIN_PAGE_SIZE);
  const [summary, latest, needsReview] = await Promise.all([
    readAll((start, end) =>
      supabase.from("leads").select("status,source").order("id").range(start, end),
    ),
    recent(),
    recent().in("status", ["NEW", "REVIEWING"]),
  ]);
  if (latest.error || needsReview.error) throw new Error("Could not load dashboard leads.");
  return { summary, latest: latest.data, needsReview: needsReview.data };
}

export async function fetchAdminOverview() {
  const today = chicagoToday();
  const [regular, pending, quotes, bookings, upcoming, customers, receipts] = await Promise.all([
    supabase
      .from("regular_ride_approvals")
      .select("ride_request_id", { count: "exact", head: true }),
    supabase
      .from("regular_ride_approvals")
      .select("ride_request_id", { count: "exact", head: true })
      .in("state", ["AWAITING_REVIEW", "AWAITING_AVAILABILITY"]),
    supabase
      .from("quotes")
      .select("id", { count: "exact", head: true })
      .in("status", ["DRAFT", "SENT"]),
    supabase.from("bookings").select("id", { count: "exact", head: true }),
    supabase
      .from("bookings")
      .select("id", { count: "exact", head: true })
      .eq("status", "CONFIRMED")
      .gte("travel_date", today),
    supabase.from("customers").select("id", { count: "exact", head: true }),
    supabase.rpc("phase7_report", {
      _kind: "receipts",
      _from: null,
      _to: null,
      _status: "VERIFIED",
      _source: "",
      _search: "",
      _unit: null,
      _offset: 0,
      _limit: 1,
    }),
  ]);
  const count = (result: { error: unknown; count: number | null }) =>
    result.error ? null : result.count;
  const ledger = receipts.error ? null : receipts.data;
  return {
    regular: count(regular),
    pending: count(pending),
    quotes: count(quotes),
    bookings: count(bookings),
    upcoming: count(upcoming),
    customers: count(customers),
    receipts:
      ledger &&
      typeof ledger === "object" &&
      "total" in ledger &&
      typeof ledger["total"] === "number"
        ? ledger["total"]
        : null,
  };
}
