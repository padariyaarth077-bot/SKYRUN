import { useAdminRefresh } from "@/components/admin-realtime";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Facebook, Globe, Instagram, MessageCircle, RefreshCw } from "lucide-react";
import { AdminShell, Panel, StatusBadge, timeAgo } from "@/components/admin-shell";
import { AdminContactDrawer } from "@/components/admin-contact-drawer";
import { AdminPagination } from "@/components/admin-pagination";
import { fetchAdminInbox, type InboxEntry } from "@/lib/admin-inbox";
import { ADMIN_PAGE_SIZE, displayAdminReference } from "@/lib/admin-data";

export const Route = createFileRoute("/_authenticated/admin/inbox")({
  head: () => ({
    meta: [{ title: "Unified inbox — Skyrun" }, { name: "robots", content: "noindex" }],
  }),
  component: UnifiedInbox,
});

const channels = [
  { label: "Website", icon: Globe },
  { label: "Instagram", icon: Instagram },
  { label: "Facebook", icon: Facebook },
  { label: "WhatsApp", icon: MessageCircle },
] as const;

function InboxLink({ entry }: { entry: InboxEntry }) {
  const className = "break-words font-semibold text-primary hover:underline";
  if (entry.kind === "regular")
    return (
      <Link className={className} to="/admin/ride-request/$id" params={{ id: entry.id }}>
        {displayAdminReference(entry.reference, "Legacy ride request")}
      </Link>
    );
  if (entry.kind === "chat")
    return (
      <Link
        className={className}
        to="/admin/chat-conversations"
        search={{ conversation: entry.id }}
      >
        {entry.reference}
      </Link>
    );
  return (
    <Link className={className} to="/admin/leads/$id" params={{ id: entry.id }}>
      {displayAdminReference(entry.reference, "Legacy enquiry")}
    </Link>
  );
}

function UnifiedInbox() {
  const [rows, setRows] = useState<InboxEntry[]>([]);
  const [channel, setChannel] = useState<(typeof channels)[number]["label"]>("Website");
  const [status, setStatus] = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [refreshing, setRefreshing] = useState(false);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    setRefreshing(true);
    try {
      const items = await fetchAdminInbox();
      if (id !== request.current) return;
      setRows(items);
      setState("ready");
    } catch {
      if (id === request.current) setState("error");
    } finally {
      if (id === request.current) setRefreshing(false);
    }
  }, []);
  useAdminRefresh(["leads", "rides", "approvals", "chat", "customers"], refresh);
  useEffect(() => {
    void refresh();
    return () => {
      request.current += 1;
    };
  }, [refresh]);
  const instagram =
    import.meta.env["VITE_SKYRUN_STAGING"] === true ||
    rows.some((entry) => entry.source === "Instagram");
  const messagePanel = channel === "Instagram" && instagram;
  const channelRows = rows.filter((entry) => (entry.source === "Instagram") === messagePanel);
  const hasInstagramMessages = channelRows.some((entry) => entry.instagramSender);
  const shown = channelRows.filter(
    (entry) =>
      (!status || entry.status === status) &&
      (!messagePanel || !unreadOnly || entry.unread) &&
      [
        entry.reference,
        entry.originalReference,
        entry.name,
        entry.email,
        entry.phone,
        entry.description,
        entry.source,
        entry.instagramSender,
      ].some((field) => field?.toLowerCase().includes(query.trim().toLowerCase())),
  );
  const currentPage = Math.min(page, Math.max(0, Math.ceil(shown.length / ADMIN_PAGE_SIZE) - 1));
  return (
    <AdminShell
      title="Unified inbox"
      subtitle="Website contacts, ride requests, and conversations in your staff scope."
      actions={
        <button
          onClick={() => void refresh()}
          disabled={refreshing || state === "loading"}
          className="inline-flex min-h-11 items-center gap-2 border border-border bg-card px-3 text-sm font-semibold"
        >
          <RefreshCw className="size-4" />
          {refreshing && state !== "loading" ? "Refreshing…" : "Refresh"}
        </button>
      }
    >
      <div aria-label="Inbox channels" className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {channels.map(({ label, icon: Icon }) => (
          <button
            key={label}
            aria-pressed={channel === label}
            onClick={() => {
              setChannel(label);
              setStatus("");
              setPage(0);
            }}
            className={`flex min-w-0 items-center gap-2 border px-3 py-3 text-left text-xs sm:text-sm ${channel === label ? "border-primary/50 bg-primary/10 text-primary" : "border-border bg-card"}`}
          >
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              <strong className="block">{label}</strong>
              <span className="text-xs text-muted-foreground">
                {label === "Website"
                  ? "Connected"
                  : label === "Instagram" && instagram
                    ? "Staging samples"
                    : "Not connected"}
              </span>
            </span>
          </button>
        ))}
      </div>
      {channel === "Website" || messagePanel ? (
        <Panel
          title={
            messagePanel
              ? hasInstagramMessages
                ? "Instagram conversations"
                : "Instagram test messages"
              : "Website records"
          }
        >
          <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)]">
            <input
              type="search"
              className="min-w-0 px-3 text-sm"
              aria-label="Search inbox"
              placeholder={
                messagePanel ? "Search Instagram conversations" : "Name, reference, or route"
              }
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
            <select
              className="min-w-0 px-3 text-sm"
              aria-label="Inbox status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              {[...new Set(channelRows.map((entry) => entry.status))].sort().map((value) => (
                <option key={value} value={value}>
                  {value.toLowerCase().replaceAll("_", " ")}
                </option>
              ))}
            </select>
            {messagePanel && (
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={unreadOnly}
                  onChange={(event) => {
                    setUnreadOnly(event.target.checked);
                    setPage(0);
                  }}
                />
                Unread only
              </label>
            )}
          </div>
          {state === "loading" && (
            <p className="p-4" role="status">
              {messagePanel ? "Loading Instagram conversations…" : "Loading website records…"}
            </p>
          )}
          {state === "error" && (
            <p className="p-4" role="alert">
              Could not load the inbox. Refresh to try again.
            </p>
          )}
          {state === "ready" &&
            (!shown.length ? (
              <p className="p-4">
                {messagePanel
                  ? "No Instagram test conversations match your filters."
                  : "No website records match your filters."}
              </p>
            ) : (
              <>
                <ul className="divide-y divide-border">
                  {shown
                    .slice(currentPage * ADMIN_PAGE_SIZE, (currentPage + 1) * ADMIN_PAGE_SIZE)
                    .map((entry) => (
                      <li
                        key={entry.kind + entry.id}
                        className="grid min-w-0 items-start gap-2 p-4 text-sm md:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_auto]"
                      >
                        <div className="min-w-0">
                          <InboxLink entry={entry} />
                          {messagePanel && entry.unread && (
                            <span className="ml-2 rounded-full bg-primary/10 px-2 py-1 text-xs font-semibold text-primary">
                              Unread
                            </span>
                          )}
                          <p className="mt-1 break-words text-muted-foreground">
                            {entry.description}
                          </p>
                        </div>
                        <div className="min-w-0">
                          {entry.name && (
                            <AdminContactDrawer
                              name={entry.name}
                              reference={displayAdminReference(entry.reference, "Legacy enquiry")}
                              email={entry.email}
                              phone={entry.phone}
                              customerId={entry.customerId}
                              trigger={
                                <button className="min-h-11 text-left font-semibold hover:text-primary hover:underline">
                                  {entry.name}
                                  <span className="sr-only">, customer details</span>
                                </button>
                              }
                            >
                              <InboxLink entry={entry} />
                            </AdminContactDrawer>
                          )}
                          <p className="text-xs text-muted-foreground">
                            {entry.source} · {timeAgo(entry.date)}
                          </p>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 md:justify-end">
                          <StatusBadge status={entry.status} />
                          {entry.conversationId && entry.kind !== "chat" && (
                            <Link
                              to="/admin/chat-conversations"
                              search={{ conversation: entry.conversationId }}
                              className="inline-flex min-h-11 items-center text-xs font-semibold text-primary underline"
                            >
                              Open conversation
                            </Link>
                          )}
                        </div>
                      </li>
                    ))}
                </ul>
                <AdminPagination page={currentPage} total={shown.length} onChange={setPage} />
              </>
            ))}
        </Panel>
      ) : (
        <Panel title={channel + " is not connected"}>
          <p className="p-4 text-sm text-muted-foreground">
            Messages from this channel will appear after its integration is configured.
          </p>
        </Panel>
      )}
    </AdminShell>
  );
}
