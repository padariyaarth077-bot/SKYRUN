import { supabase } from "@/integrations/supabase/client";
import { fetchLeads, leadSourceLabel, readAll } from "@/lib/admin-data";
import { WEBSITE_LEAD_SOURCES } from "@/lib/admin-overview";
import { qrRideSource } from "@/lib/qr-ride";

export type InboxEntry = {
  id: string;
  kind: "lead" | "regular" | "chat";
  reference: string;
  originalReference?: string;
  description: string;
  source: string;
  status: string;
  date: string;
  customerId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  conversationId: string | null;
  instagramSender?: string | null;
  unread?: boolean;
};

type RegularRow = {
  ride_request_id: string;
  state: string;
  category_code: string;
  created_at: string;
  ride_requests: {
    intake_source?: string | null;
    request_number: string;
    staff_reference: string | null;
    customer_id: string;
    pickup_location: string;
    dropoff_location: string;
    customers: { full_name: string; email: string | null; phone: string | null } | null;
  };
};

export async function fetchAdminInbox(): Promise<InboxEntry[]> {
  const [leads, regular, chats] = await Promise.all([
    fetchLeads(),
    readAll<RegularRow>((start, end) =>
      supabase
        .from("regular_ride_approvals")
        .select(
          "ride_request_id,state,category_code,created_at,ride_requests!inner(request_number,staff_reference,customer_id,pickup_location,dropoff_location,intake_source,customers(full_name,email,phone))",
        )
        .order("created_at", { ascending: false })
        .order("ride_request_id")
        .range(start, end)
        .overrideTypes<RegularRow[], { merge: false }>(),
    ),
    readAll((start, end) =>
      supabase
        .from("chat_inbox")
        .select(
          "id,lead_id,lead_number,customer_id,customer_name,customer_email,customer_phone,status,updated_at,channel,unread",
        )
        .order("updated_at", { ascending: false })
        .order("id")
        .range(start, end),
    ),
  ]);
  const conversationByLead = new Map<string, string>();
  for (const chat of chats) {
    if (chat.lead_id && !conversationByLead.has(chat.lead_id))
      conversationByLead.set(chat.lead_id, chat.id);
  }
  const website = leads.filter((lead) =>
    WEBSITE_LEAD_SOURCES.some((source) => source === lead.source),
  );
  const linked = new Set(website.map((lead) => lead.id));
  return [
    ...website.map((lead): InboxEntry => ({
      id: lead.id,
      kind: "lead",
      reference: lead.staff_reference ?? lead.lead_number,
      originalReference: lead.lead_number,
      description: lead.subject ?? "Website enquiry",
      source:
        lead.source === "RIDE_ENQUIRY" ? "Website ride enquiry" : leadSourceLabel(lead.source),
      status: lead.status,
      date: lead.created_at,
      customerId: lead.customer_id,
      name: lead.customers?.full_name ?? null,
      email: lead.customers?.email ?? null,
      phone: lead.customers?.phone ?? null,
      conversationId: conversationByLead.get(lead.id) ?? null,
    })),
    ...regular.map((approval): InboxEntry => {
      const ride = approval.ride_requests;
      return {
        id: approval.ride_request_id,
        kind: "regular",
        reference: ride.staff_reference ?? ride.request_number,
        originalReference: ride.request_number,
        description: `${approval.category_code.replaceAll("-", " ")} · ${ride.pickup_location} → ${ride.dropoff_location}`,
        source: ride.intake_source === qrRideSource ? "Connect card QR" : "Website regular request",
        status: approval.state,
        date: approval.created_at,
        customerId: ride.customer_id,
        name: ride.customers?.full_name ?? null,
        email: ride.customers?.email ?? null,
        phone: ride.customers?.phone ?? null,
        conversationId: null,
      };
    }),
    ...chats
      .filter((chat) => chat.channel === "INSTAGRAM" || !chat.lead_id || !linked.has(chat.lead_id))
      .map((chat): InboxEntry => ({
        id: chat.id,
        kind: "chat",
        reference: chat.channel === "INSTAGRAM" ? "Instagram conversation" : "Chat conversation",
        description: chat.channel === "INSTAGRAM"
            ? "Staging sample message"
            : "Website chat",
        source: chat.channel === "INSTAGRAM" ? "Instagram" : "Website chat",
        status: chat.status,
        date: chat.updated_at,
        customerId: chat.customer_id,
        name: chat.customer_name,
        email: chat.customer_email,
        phone: chat.customer_phone,
        conversationId: chat.id,
        ...(chat.lead_number ? { originalReference: chat.lead_number } : {}),
        unread: chat.unread,
      })),
  ].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
}
