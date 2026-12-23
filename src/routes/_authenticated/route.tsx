import { AdminPwaProvider } from "@/components/admin-pwa";
import { adminHref, adminReturnTarget } from "@/lib/admin-routes";
/**
 * _authenticated layout route — protects ALL /admin/* pages.
 *
 * Security model (defence-in-depth):
 *   1. Supabase `getUser(token)` verifies the session with the auth server.
 *      The local session only provides the token and candidate user ID.
 *   2. Role check — confirms the authenticated user has at least one valid
 *      staff role in `user_roles`. A row must exist; holding no role is denied.
 *   3. Both checks happen in `beforeLoad`, which runs before any component
 *      renders — no flash of protected content is possible.
 *   4. The redirect target is the private login path from the central config,
 *      never the public /auth route.
 *
 * RLS on every Supabase table provides the database-level enforcement layer
 * independently of this frontend guard.
 */
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { NotificationProvider } from "@/components/notification-context";
import { AdminRealtimeProvider } from "@/components/admin-realtime";
import { ADMIN_LOGIN_PATH } from "@/lib/admin-routes";
import { managementPage } from "@/lib/admin-access";

async function measureAuthStage<T>(name: string, run: () => PromiseLike<T>) {
  const start = performance.now();
  try {
    return await run();
  } finally {
    performance.measure(`skyrun-auth:${name}`, { start });
  }
}

// All roles that are permitted to access the admin portal.
const ALLOWED_ROLES = [
  "SUPER_ADMIN",
  "ADMIN",
  "MANAGER",
  "DISPATCHER",
  "SUPPORT",
  "CONTENT_MANAGER",
] as const;

export const Route = createFileRoute("/_authenticated")({
  head: () => ({
    meta: [
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
    ],
  }),
  // Must be client-side only — `getUser()` needs the browser session storage.
  ssr: false,

  beforeLoad: async ({ location }) => {
    const login = () => {
      const next = adminReturnTarget(location.href);
      return redirect({ to: ADMIN_LOGIN_PATH, search: next ? { next } : {} });
    };
    const {
      data: { session },
      error: sessionError,
    } = await supabase.auth.getSession();
    if (sessionError || !session) throw login();

    // Both checks use the same token. The guard only trusts the verified identity.
    const authorization = `Bearer ${session.access_token}`;
    const [identity, staff, permission] = await Promise.all([
      measureAuthStage("identity-validation", () => supabase.auth.getUser(session.access_token)),
      measureAuthStage("role-authorization", () =>
        supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", session.user.id)
          .in("role", [...ALLOWED_ROLES])
          .limit(1)
          .setHeader("Authorization", authorization),
      ),
      managementPage(location.pathname)
        ? supabase.rpc("phase9_management_access").setHeader("Authorization", authorization)
        : null,
    ]);
    const user = identity.data.user;
    if (identity.error || !user || user.id !== session.user.id) throw login();

    if (staff.error || !staff.data?.length) {
      // Authenticated but not a staff member — sign out to avoid a confused
      // state, then redirect to login.
      await supabase.auth.signOut();
      throw redirect({
        to: ADMIN_LOGIN_PATH,
      });
    }

    if (permission && (permission.error || permission.data !== true))
      throw new Error("Management access is required for this page. Check your role and retry.");
    return { user };
  },

  component: AuthenticatedLayout,
  errorComponent: () => (
    <main className="mx-auto max-w-xl space-y-4 p-8">
      <h1 className="text-xl font-semibold">Page unavailable</h1>
      <p role="alert">
        Check your staff permissions and connection, then retry. No records were changed.
      </p>
      <a href={adminHref("/admin")} className="underline">
        Return to dashboard
      </a>
    </main>
  ),
});

function AuthenticatedLayout() {
  const { user } = Route.useRouteContext();
  return (
    <AdminRealtimeProvider key={user.id} userId={user.id}>
      <NotificationProvider userId={user.id}>
        <AdminPwaProvider userId={user.id}>
          <Outlet />
        </AdminPwaProvider>
      </NotificationProvider>
    </AdminRealtimeProvider>
  );
}
