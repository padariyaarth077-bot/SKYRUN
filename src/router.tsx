import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { adminRewrite, isAdminRoute, rememberAdminBack } from "@/lib/admin-routes";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    rewrite: adminRewrite,
    defaultPreloadStaleTime: 0,
  });
  if (typeof window !== "undefined") {
    router.subscribe("onResolved", ({ fromLocation, toLocation }) => {
      const key = toLocation.state.__TSR_key;
      if (!key || !fromLocation || toLocation.state.__TSR_index !== fromLocation.state.__TSR_index + 1)
        return;
      rememberAdminBack(router, key, isAdminRoute(fromLocation.pathname) && isAdminRoute(toLocation.pathname));
    });
  }

  return router;
};
