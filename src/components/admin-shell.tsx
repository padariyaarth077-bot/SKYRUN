import { pwaRelease } from "@/lib/admin-pwa";
import { revokeCurrentPush } from "@/lib/admin-pwa-client";
import { OFFICIAL_LOGO } from "@/lib/branding";
import { AdminPageHeader } from "@/components/admin-page-header";
import { useAdminConnection } from "@/components/admin-realtime";
import { NotificationBell, useNotifications } from "@/components/notification-context";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ADMIN_LOGIN_PATH, adminHref } from "@/lib/admin-routes";
import {
  LayoutDashboard,
  Inbox,
  AlertCircle,
  Mail,
  Car,
  MessageSquare,
  ClipboardList,
  FileText,
  CalendarCheck,
  Truck,
  Layers,
  Users,
  History,
  Briefcase,
  MapPin,
  BarChart3,
  ShieldCheck,
  Bell,
  ScrollText,
  Settings,
  Menu,
  LogOut,
  Search,
  ExternalLink,
  MoreHorizontal,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const LEAD_STATUSES = [
  "NEW",
  "REVIEWING",
  "GENUINE",
  "SPAM",
  "CONTACTED",
  "QUALIFIED",
  "LOST",
] as const;

const STATUS_STYLES: Record<string, string> = {
  PENDING: "bg-amber-50 text-amber-800 ring-amber-200",
  CONFIRMED: "bg-blue-50 text-blue-700 ring-blue-200",
  COMPLETED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-700 ring-rose-200",
  ACCEPTED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  SENT: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  DRAFT: "bg-slate-100 text-slate-700 ring-slate-200",
  EXPIRED: "bg-slate-100 text-slate-700 ring-slate-200",
  DECLINED: "bg-rose-50 text-rose-700 ring-rose-200",
  VERIFIED: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  UNVERIFIED: "bg-amber-50 text-amber-800 ring-amber-200",
  REVERSED: "bg-rose-50 text-rose-700 ring-rose-200",
  NEW: "bg-info/12 text-info ring-info/25",
  REVIEWING: "bg-warning/15 text-foreground ring-warning/40",
  GENUINE: "bg-success/12 text-success ring-success/30",
  SPAM: "bg-destructive/10 text-destructive ring-destructive/25",
  CONTACTED: "bg-accent text-accent-foreground ring-primary/20",
  QUALIFIED: "bg-primary/12 text-primary ring-primary/25",
  LOST: "bg-muted text-muted-foreground ring-border",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${STATUS_STYLES[status] ?? "bg-muted ring-border"}`}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ")}
    </span>
  );
}

type NavItem = {
  label: string;
  icon: typeof Inbox;
  to: string;
  params?: Record<string, string>;
  search?: Record<string, string>;
};
const m = (label: string, icon: NavItem["icon"], module: string): NavItem => ({
  label,
  icon,
  to: "/admin/m/$module",
  params: { module },
});

const NAV: { section: string; items: NavItem[] }[] = [
  { section: "Overview", items: [{ label: "Dashboard", icon: LayoutDashboard, to: "/admin" }] },
  {
    section: "Leads",
    items: [
      { label: "Unified inbox", icon: Inbox, to: "/admin/inbox" },
      { label: "All Leads", icon: Inbox, to: "/admin/leads" },
      {
        label: "Needs Review",
        icon: AlertCircle,
        to: "/admin/leads",
        search: { status: "NEEDS_REVIEW" },
      },
      m("Contact Messages", Mail, "contact-messages"),
      m("Ride Enquiries", Car, "ride-enquiries"),
      { label: "Chat Conversations", icon: MessageSquare, to: "/admin/chat-conversations" },
    ],
  },
  {
    section: "Operations",
    items: [
      m("Ride Requests", ClipboardList, "ride-requests"),
      m("Quotes", FileText, "quotes"),
      m("Bookings", CalendarCheck, "bookings"),
    ],
  },
  {
    section: "Fleet",
    items: [
      m("Vehicles", Truck, "vehicles"),
      m("Vehicle Categories", Layers, "vehicle-categories"),
    ],
  },
  {
    section: "Customers",
    items: [{ label: "Customers", icon: Users, to: "/admin/customers" }],
  },
  {
    section: "Business",
    items: [
      m("Services", Briefcase, "services"),
      m("Service Areas", MapPin, "service-areas"),
      m("Reports", BarChart3, "analytics"),
      m("Invoice Drafts", FileText, "invoices"),
      m("Payment Previews", ScrollText, "receipts"),
    ],
  },
  {
    section: "System",
    items: [
      m("Team & Roles", ShieldCheck, "team"),
      m("Notifications", Bell, "notifications"),
      m("Communications", Mail, "communications"),
      m("Audit Log", ScrollText, "audit-log"),
      { label: "Settings", icon: Settings, to: "/admin/settings" },
    ],
  },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const loc = useRouterState({ select: (s) => s.location });
  const isActive = (it: NavItem) => {
    const path = it.params ? it.to.replace("$module", it.params["module"]!) : it.to;
    if (
      loc.pathname.replace(/\/$/, "") !== path &&
      !(path === "/admin/leads" && loc.pathname.startsWith("/admin/leads/") && !it.search)
    )
      return false;
    const st = (loc.search as Record<string, unknown>)["status"];
    return it.search ? st === it.search["status"] : path !== "/admin/leads" || !st;
  };
  return (
    <nav
      aria-label="Admin navigation"
      className="flex h-full flex-col border-r border-border bg-adm-side pb-[env(safe-area-inset-bottom)] text-adm-side-fg"
    >
      <div className="mb-4 flex shrink-0 items-center gap-3 border-b border-border px-5 py-5">
        <img
          src={OFFICIAL_LOGO}
          width="72"
          height="72"
          alt="Skyrun Limo official logo"
          className="size-12 shrink-0 object-contain mix-blend-multiply"
        />
        <div>
          <div className="text-sm font-bold tracking-[0.18em]">
            SKYRUN <span className="font-normal text-adm-side-muted">LIMO</span>
          </div>
          <div className="mt-0.5 text-xs text-adm-side-muted">Operations workspace</div>
        </div>
      </div>
      <div className="flex-1 space-y-5 overflow-y-auto px-3 pb-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {NAV.map((g) => (
          <div key={g.section}>
            <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-adm-side-muted">
              {g.section}
            </div>
            {g.items.map((it) => {
              const active = isActive(it);
              const Icon = it.icon;
              return (
                <Link
                  key={it.label}
                  to={it.to as "/admin"}
                  params={it.params as never}
                  search={(it.search ?? {}) as never}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm transition-colors ${active ? "bg-primary/10 font-semibold text-primary" : "text-adm-side-fg/85 hover:bg-muted"}`}
                >
                  <span className="rounded-lg p-1.5">
                    <Icon aria-hidden="true" className="size-4 shrink-0" />
                  </span>
                  {it.label}
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

export function AdminShell({
  title,
  subtitle,
  actions,
  children,
}: {
  title: string;
  subtitle?: string | undefined;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const location = useRouterState({ select: (state) => state.location });
  const unread = useNotifications()?.unread ?? 0;
  const connection = useAdminConnection();
  useEffect(() => {
    if (!location.pathname.replace(/\/$/, "").startsWith("/admin/leads")) return;
    const routeQuery = (location.search as Record<string, unknown>)["q"];
    setQ(typeof routeQuery === "string" ? routeQuery : "");
  }, [location.pathname, location.search]);
  const signOut = async () => {
    if (pwaRelease.enabled) await revokeCurrentPush();
    await supabase.auth.signOut();
    if (pwaRelease.enabled) window.location.replace(adminHref(ADMIN_LOGIN_PATH));
    else navigate({ to: ADMIN_LOGIN_PATH, replace: true });
  };
  return (
    <div className="admin min-h-screen bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <Sidebar />
      </aside>
      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 flex min-h-16 items-center gap-2 border-b border-border bg-card/95 px-3 pt-[env(safe-area-inset-top)] backdrop-blur sm:gap-4 sm:px-6">
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <button
                className="grid size-11 shrink-0 place-items-center rounded-xl hover:bg-muted lg:hidden"
                aria-label="Menu"
              >
                <Menu className="size-5" />
              </button>
            </SheetTrigger>
            <SheetContent
              side="left"
              className="admin w-[min(19rem,90vw)] bg-card p-0 pt-[env(safe-area-inset-top)]"
              aria-describedby={undefined}
            >
              <SheetTitle className="sr-only">Operations menu</SheetTitle>
              <Sidebar onNavigate={() => setOpen(false)} />
            </SheetContent>
          </Sheet>
          <span className="hidden shrink-0 font-semibold lg:block">Skyrun Operations</span>
          <form
            role="search"
            className="group relative min-w-0 max-w-sm flex-1 lg:ml-auto"
            onSubmit={(e) => {
              e.preventDefault();
              navigate({ to: "/admin/leads", search: { q } as never });
            }}
          >
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-violet-500 transition-colors group-focus-within:text-primary" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search leads"
              placeholder="Search leads…"
              className="h-11 w-full rounded-xl border border-violet-200/80 bg-white py-2 pl-10 pr-3 text-base text-foreground shadow-[0_2px_12px_rgba(82,52,187,0.08)] outline-none transition duration-200 placeholder:text-muted-foreground/75 focus:border-primary focus:bg-white focus:shadow-[0_6px_20px_rgba(82,52,187,0.15)] focus:ring-2 focus:ring-primary/15 sm:text-sm"
            />
          </form>
          <div className="ml-auto flex shrink-0 items-center gap-1 lg:ml-0">
            <span
              role="status"
              data-crm-connection={connection}
              className="rounded-full border border-border bg-accent px-2 py-1 text-[10px] font-semibold text-primary"
              title={connection === "Live" ? "Realtime connected" : "Data refresh fallback"}
            >
              {connection}
            </span>
            <Link
              to="/"
              className="hidden items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted sm:flex"
            >
              <ExternalLink className="size-4" />
              Website
            </Link>
            <NotificationBell />
            <button
              onClick={signOut}
              aria-label="Sign out"
              className="flex min-h-11 items-center gap-1.5 rounded-xl px-2.5 text-sm text-muted-foreground hover:bg-muted"
            >
              <LogOut className="size-4" />
              <span className="hidden sm:inline">Sign out</span>
            </button>
          </div>
        </header>
        <main className="adm-in mx-auto max-w-[1540px] px-4 pt-6 pb-[calc(5rem+env(safe-area-inset-bottom))] sm:px-6 lg:pb-10">
          <AdminPageHeader title={title} subtitle={subtitle} actions={actions} />
          {children}
        </main>
      </div>
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-border bg-card/95 px-1 pt-1 pb-[calc(.25rem+env(safe-area-inset-bottom))] shadow-lg backdrop-blur lg:hidden"
      >
        <Link to="/admin" activeOptions={{ exact: true }} className="adm-mobile-link">
          <LayoutDashboard />
          Home
        </Link>
        <Link to="/admin/inbox" className="adm-mobile-link">
          <Inbox />
          Inbox
        </Link>
        <Link
          to="/admin/m/$module"
          params={{ module: "ride-requests" }}
          className="adm-mobile-link"
        >
          <Car />
          Rides
        </Link>
        <Link
          to="/admin/m/$module"
          params={{ module: "notifications" }}
          className="adm-mobile-link relative"
          aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"}
        >
          <Bell />
          Alerts
          {unread > 0 && (
            <span className="absolute top-0 left-[calc(50%+5px)] rounded-full bg-rose-600 px-1 text-[9px] text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
        <button onClick={() => setOpen(true)} className="adm-mobile-link">
          <MoreHorizontal />
          More
        </button>
      </nav>
    </div>
  );
}

export function Panel({
  title,
  action,
  children,
  className = "",
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`min-w-0 rounded-2xl border border-border/80 bg-card shadow-[0_3px_14px_#4d42c808] ${className}`}
    >
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-4 sm:px-5">
          <h2 className="text-sm font-semibold">{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
