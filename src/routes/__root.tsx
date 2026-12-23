import { organizationJsonLd } from "@/lib/seo";
import { ADMIN_LOGIN_PATH, isAdminRoute } from "@/lib/admin-routes";
import { appleIcon, pwaPath, pwaRelease } from "@/lib/admin-pwa";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { CookieConsent } from "@/components/cookie-consent";
import { MetaPixelTracker } from "@/components/meta-pixel-tracker";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  if (import.meta.env.DEV) console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Skyrun Limo | Chicago Chauffeur Service" },
      {
        name: "description",
        content:
          "Private chauffeur transportation for Chicago and surrounding suburbs. Request an airport transfer, business journey or special vehicle.",
      },
      { name: "author", content: "Skyrun Limo LLC" },
      { name: "theme-color", content: "#f7f9fc" },
      { property: "og:title", content: "Skyrun Limo | Chicago Chauffeur Service" },
      {
        property: "og:description",
        content: "Your Chicago journey, personally arranged with Skyrun Limo.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://www.skyrunlimo.com/" },
      {
        property: "og:image",
        content: "https://www.skyrunlimo.com/branding/skyrun-logo-social.jpg",
      },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { property: "og:image:alt", content: "Skyrun Limo official logo — Premium Limo Service" },
      { name: "twitter:title", content: "Skyrun Limo | Chicago Chauffeur Service" },
      {
        name: "twitter:description",
        content:
          "Private chauffeur transportation for Chicago and surrounding suburbs. Request an airport transfer, business journey or special vehicle.",
      },
      {
        name: "twitter:image",
        content: "https://www.skyrunlimo.com/branding/skyrun-logo-social.jpg",
      },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      {
        rel: "icon",
        href: "/branding/skyrun-logo-header.png",
        type: "image/png",
        sizes: "512x512",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const adminPwa = useRouterState({
    select: ({ location: { pathname } }) =>
      pwaRelease.enabled &&
      (isAdminRoute(pathname) || pathname === ADMIN_LOGIN_PATH || pathname.startsWith(ADMIN_LOGIN_PATH + "/")),
  });
  return (
    <html lang="en">
      <head>
        <HeadContent />
        <link rel="apple-touch-icon" href={adminPwa ? appleIcon : "/branding/skyrun-logo-header.png"} />
        {adminPwa && <link rel="manifest" href={pwaPath + "/manifest.webmanifest"} />}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(organizationJsonLd).replace(/</g, "\\u003c"),
          }}
        />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <MetaPixelTracker />
      <CookieConsent />
    </QueryClientProvider>
  );
}
