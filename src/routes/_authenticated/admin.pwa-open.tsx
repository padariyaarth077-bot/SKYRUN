import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { z } from "zod";
import { AdminShell } from "@/components/admin-shell";
import { adminHref } from "@/lib/admin-routes";
import { pwaAction } from "@/lib/admin-pwa-client";
import { notificationEntityTypes, notificationRoute } from "@/lib/notifications";

export const Route = createFileRoute("/_authenticated/admin/pwa-open")({
  validateSearch: (search) => ({ notice: z.string().uuid().catch("").parse(search["notice"]) }),
  component: OpenNotification,
});

const related = z.object({
  entity_type: z.enum(notificationEntityTypes),
  entity_id: z.string().uuid(),
});
function OpenNotification() {
  const { notice } = Route.useSearch();
  const [unavailable, setUnavailable] = useState(!notice);
  useEffect(() => {
    if (!notice) {
      setUnavailable(true);
      return;
    }
    const signal = new AbortController();
    void pwaAction({ action: "open", notice }, signal.signal)
      .then((value) => {
        if (signal.signal.aborted) return;
        const target = notificationRoute(related.parse(value));
        if (target) window.location.replace(target);
        else setUnavailable(true);
      })
      .catch(() => {
        if (!signal.signal.aborted) setUnavailable(true);
      });
    return () => signal.abort();
  }, [notice]);
  return (
    <AdminShell title="Notification">
      <div className="space-y-3 rounded-2xl border border-border bg-card p-6">
        <p role="status">
          {unavailable
            ? "This notification is unavailable. It may have been removed or belong to another account."
            : "Opening notification…"}
        </p>
        <a
          className="font-semibold text-primary underline"
          href={adminHref("/admin/m/notifications")}
        >
          Go to Notification Center
        </a>
      </div>
    </AdminShell>
  );
}
