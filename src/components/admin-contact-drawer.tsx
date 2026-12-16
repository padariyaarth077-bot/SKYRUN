import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

export function AdminContactDrawer({
  name,
  email,
  phone,
  customerId,
  reference,
  trigger,
  children,
}: {
  name: string | null;
  email: string | null;
  phone: string | null;
  customerId: string | null;
  reference: string;
  trigger: ReactNode;
  children?: ReactNode;
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>{trigger}</SheetTrigger>
      <SheetContent className="admin w-full overflow-y-auto overscroll-contain bg-background pt-[max(1.5rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-lg">
        <SheetTitle className="pr-8 font-display">{name || "Customer details"}</SheetTitle>
        <SheetDescription className="break-words">{reference}</SheetDescription>
        <dl className="my-5 space-y-3 rounded-2xl border border-border bg-card p-4 text-sm">
          <div>
            <dt className="text-muted-foreground">Email</dt>
            <dd className="break-all">{email || "Unavailable"}</dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Phone</dt>
            <dd className="break-words">{phone || "Unavailable"}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {customerId && (
            <Link
              to="/admin/customer/$id"
              params={{ id: customerId }}
              className="font-semibold text-primary underline"
            >
              Open customer history
            </Link>
          )}
          {children}
        </div>
      </SheetContent>
    </Sheet>
  );
}
