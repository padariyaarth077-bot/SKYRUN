import {
  Fragment,
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "@tanstack/react-router";
import { RealtimeClient } from "@supabase/realtime-js";
import { supabase } from "@/integrations/supabase/client";
import { usePolling } from "@/lib/use-polling";

type Area =
  | "leads"
  | "rides"
  | "approvals"
  | "quotes"
  | "bookings"
  | "customers"
  | "chat"
  | "activity"
  | "notifications"
  | "access"
  | "communications";
type Refresh = (resync: boolean, notificationIds: readonly string[]) => Promise<unknown> | void;
type Listener = (area: Area | null, notificationIds?: readonly string[]) => void;
type Connection = "Live" | "Reconnecting" | "Offline" | "Refreshing";
type State = { connection: Connection; listeners: Set<Listener> };
const Context = createContext<State | null>(null);

export function AdminRealtimeProvider({
  children,
  userId,
}: {
  children: ReactNode;
  userId: string;
}) {
  const [connection, setConnection] = useState<Connection>("Refreshing");
  const [revision, setRevision] = useState(0);
  const [accessRevision, setAccessRevision] = useState(0);
  const [listeners] = useState(() => new Set<Listener>());
  const router = useRouter();

  useEffect(() => {
    let active = true;
    let offline = !navigator.onLine;
    const localUrl = import.meta.env["VITE_LOCAL_REALTIME_URL"] as string | undefined;
    const client = localUrl
      ? new RealtimeClient(localUrl, {
          params: { apikey: import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] },
        })
      : supabase.realtime;
    const recent = new Set<string>();
    const channel = client.channel("crm-refresh", {
      config: { postgres_changes_options: { wait: true } },
    });
    const resync = () => listeners.forEach((listener) => listener(null));
    const disconnected = () => setConnection(offline ? "Offline" : "Reconnecting");
    const remove = () => {
      active = false;
      void client.removeChannel(channel);
      if (localUrl) void client.disconnect();
    };
    const { data: auth } = supabase.auth.onAuthStateChange((event, session) => {
      if (!session || session.user.id !== userId || event === "SIGNED_OUT") {
        remove();
        return;
      }
      if (active) void client.setAuth(session.access_token);
    });
    setConnection(offline ? "Offline" : "Refreshing");
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        const session = data.session;
        if (!active || !session || session.user.id !== userId) return;
        return client.setAuth(session.access_token).then(() => {
          if (!active) return;
          channel
            .on(
              "postgres_changes",
              { event: "INSERT", schema: "public", table: "crm_refresh_signals" },
              ({ new: signal }) => {
                if (!active || typeof signal["id"] !== "string" || recent.has(signal["id"])) return;
                recent.add(signal["id"]);
                if (recent.size > 512) recent.delete(recent.values().next().value!);
                if (signal["area"] === "access") {
                  remove();
                  setConnection("Refreshing");
                  setAccessRevision((n) => n + 1);
                  void router.invalidate().finally(() => setRevision((n) => n + 1));
                  return;
                }
                const ids = signal["notification_ids"];
                const notificationIds =
                  signal["area"] === "notifications" &&
                  document.visibilityState === "visible" &&
                  Array.isArray(ids)
                    ? ids.filter((id): id is string => typeof id === "string")
                    : undefined;
                listeners.forEach((listener) => listener(signal["area"] as Area, notificationIds));
              },
            )
            .subscribe((state) => {
              if (!active) return;
              if (state === "SUBSCRIBED") {
                setConnection("Live");
                resync();
              } else disconnected();
            });
        });
      })
      .catch(() => {
        if (active) disconnected();
      });
    const connectivity = () => {
      offline = !navigator.onLine;
      disconnected();
      if (offline) remove();
      else setRevision((n) => n + 1);
    };
    window.addEventListener("online", connectivity);
    window.addEventListener("offline", connectivity);
    window.addEventListener("focus", resync);
    window.addEventListener("skyrun-admin-resume", resync);
    return () => {
      auth.subscription.unsubscribe();
      remove();
      window.removeEventListener("online", connectivity);
      window.removeEventListener("offline", connectivity);
      window.removeEventListener("focus", resync);
      window.removeEventListener("skyrun-admin-resume", resync);
    };
  }, [userId, revision, router, listeners]);

  return (
    <Context.Provider value={{ connection, listeners }}>
      <Fragment key={accessRevision}>{children}</Fragment>
    </Context.Provider>
  );
}

export function useAdminConnection() {
  return useContext(Context)?.connection ?? "Refreshing";
}

export function useAdminRefresh(areas: readonly Area[], refresh: Refresh, milliseconds = 5000) {
  const state = useContext(Context);
  const latest = useRef(refresh);
  latest.current = refresh;
  const queueRefresh = useRef<(silent: boolean, notificationIds?: readonly string[]) => void>(null);
  const key = areas.join("/");
  const listeners = state?.listeners;
  useEffect(() => {
    if (!listeners || !key) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let busy = false;
    let pending = false;
    let silent = false;
    let disposed = false;
    const pendingNotificationIds = new Set<string>();
    const allowed = key.split("/");
    const run = async () => {
      timer = undefined;
      if (disposed || busy || !pending) return;
      pending = false;
      busy = true;
      const resync = silent;
      silent = false;
      const notificationIds = [...pendingNotificationIds];
      pendingNotificationIds.clear();
      try {
        await latest.current(resync, notificationIds);
      } catch {
        // The existing loader owns its error state.
      } finally {
        busy = false;
        if (pending && !disposed) timer = setTimeout(() => void run(), 90);
      }
    };
    const enqueue = (resync: boolean, notificationIds: readonly string[] = []) => {
      pending = true;
      silent ||= resync;
      for (const id of notificationIds) pendingNotificationIds.add(id);
      if (!busy && !timer) timer = setTimeout(() => void run(), 90);
    };
    queueRefresh.current = enqueue;
    const listener: Listener = (area, notificationIds) => {
      if (!area || allowed.includes(area)) enqueue(area === null, notificationIds);
    };
    listeners.add(listener);
    return () => {
      disposed = true;
      queueRefresh.current = null;
      clearTimeout(timer);
      listeners.delete(listener);
    };
  }, [key, listeners]);
  usePolling(
    async () => queueRefresh.current?.(false),
    Boolean(key) && state !== null && !["Live", "Offline"].includes(state.connection),
    milliseconds,
  );
}
