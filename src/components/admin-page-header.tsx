import { ChevronLeft } from "lucide-react";
import { Link, useRouter, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { adminParent, hasAdminBack } from "@/lib/admin-routes";

export function AdminPageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string | undefined;
  actions: ReactNode;
}) {
  const router = useRouter();
  const location = useRouterState({ select: (state) => state.location });
  const parent = adminParent(location.pathname, "conversation" in location.search);
  return (
    <div
      className={`mb-6 flex flex-wrap items-end justify-between gap-4 ${parent ? "rounded-2xl border border-border bg-card p-3 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0" : ""}`}
    >
      <div className="flex min-w-0 items-start gap-3">
        {parent && (
          <Link
            to={parent as "/admin"}
            className="grid size-11 shrink-0 place-items-center rounded-xl border border-border bg-accent text-primary lg:hidden"
            aria-label="Back to previous admin screen"
            onClick={(event) => {
              if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
                return;
              if (hasAdminBack(router, location.state.__TSR_key) && router.history.canGoBack()) {
                event.preventDefault();
                router.history.back();
              }
            }}
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
        )}
        <div className="min-w-0">
          <h1 className="break-words font-display text-2xl font-bold tracking-tight sm:text-3xl">
            {title}
          </h1>
          {subtitle && <p className="mt-1 break-words text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {actions}
    </div>
  );
}
