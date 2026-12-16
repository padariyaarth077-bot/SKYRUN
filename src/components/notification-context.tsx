import { adminHref } from "@/lib/admin-routes";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import { Toaster } from "@/components/ui/sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAdminRefresh } from "@/components/admin-realtime";
import {
  defaultPreferences,
  notificationRoute,
  parsePreferences,
  shouldAlert,
  snapshotSchema,
  soundAllowed,
  type NotificationPreferences,
  type StaffNotification,
} from "@/lib/notifications";
import {
  closeNotificationAudio,
  playNotificationSound,
  unlockNotificationAudio,
} from "@/lib/notification-sound";
type State = {
  rows: StaffNotification[];
  unread: number | null;
  through: string;
  preferences: NotificationPreferences;
  error: string;
  refresh: () => Promise<void>;
  action: (action: string, id?: string, prefs?: NotificationPreferences) => Promise<boolean>;
};
const Context = createContext<State | null>(null);
async function announceWithLock(key: string, announce: () => void) {
  if (!navigator.locks) return announce();

  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let announced = false;
  const announceOnce = () => {
    if (announced) return;
    announced = true;
    announce();
  };
  try {
    await Promise.race([
      navigator.locks.request(key, { signal: controller.signal }, announceOnce),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 250);
      }),
    ]);
  } catch {
    // The notification's saved ID still guards playback when locking is unavailable.
  } finally {
    clearTimeout(timer);
    if (!announced) controller.abort();
  }
  announceOnce();
}
export function useNotifications() {
  return useContext(Context);
}
export function NotificationProvider({
  userId,
  children,
}: {
  userId: string;
  children: ReactNode;
}) {
  const [rows, setRows] = useState<StaffNotification[]>([]),
    [unread, setUnread] = useState<number | null>(null),
    [through, setThrough] = useState("0"),
    [preferences, setPreferences] = useState(defaultPreferences),
    [error, setError] = useState("");
  const pending = useRef<Set<string> | null>(null),
    inFlight = useRef<Promise<void> | null>(null),
    alive = useRef(true),
    generation = useRef(0),
    seen = useRef(new Set<string>()),
    activeConversation = useRef<string | null>(null),
    mutating = useRef(false);
  const invalidate = useCallback(() => {
    alive.current = false;
    generation.current++;
    pending.current = null;
  }, []);
  const loadSnapshot = useCallback(
    async (notificationIds: ReadonlySet<string>) => {
      const token = generation.current;
      try {
        const result = await supabase.rpc("phase8_snapshot", { _include_sound_tone: true });
        if (result.error) throw Error();
        const data = snapshotSchema.parse(result.data),
          prefs = parsePreferences(data.preferences);
        if (!alive.current || generation.current !== token) return;
        setRows(data.rows);
        setUnread(data.unread);
        setThrough(data.through);
        setPreferences(prefs);
        setError("");
        if (!notificationIds.size || document.visibilityState !== "visible") return;
        let batchSound: StaffNotification["severity"] | undefined;
        for (const n of [...data.rows].reverse()) {
          if (!notificationIds.has(n.id) || n.read_at || seen.current.has(n.id)) continue;
          seen.current.add(n.id);
          if (seen.current.size > 1000) seen.current.delete(seen.current.values().next().value!);
          if (!shouldAlert(n, prefs, activeConversation.current)) continue;
          const announce = () => {
            if (
              !alive.current ||
              generation.current !== token ||
              document.visibilityState !== "visible"
            )
              return;
            const key = `skyrun-notifications/${userId}`;
            try {
              const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
              const ids = Array.isArray(saved)
                ? saved.filter((x) => typeof x === "string").slice(-999)
                : [];
              if (ids.includes(n.id)) return;
              localStorage.setItem(key, JSON.stringify([...ids, n.id]));
            } catch {
              /* Same-tab dedup still applies if storage is unavailable. */
            }
            const route = notificationRoute(n);
            toast(n.title, {
              id: n.id,
              description: n.severity,
              duration: 6000,
              action: route
                ? { label: "Open record", onClick: () => window.location.assign(route) }
                : undefined,
            });
            if (
              soundAllowed(n, prefs) &&
              (!batchSound ||
                ["NORMAL", "IMPORTANT", "URGENT"].indexOf(n.severity) >
                  ["NORMAL", "IMPORTANT", "URGENT"].indexOf(batchSound))
            )
              batchSound = n.severity;
          };
          await announceWithLock(`skyrun-alert/${userId}`, announce);
        }
        if (
          batchSound &&
          alive.current &&
          generation.current === token &&
          document.visibilityState === "visible"
        )
          playNotificationSound(batchSound, prefs.volume, prefs.sound_tone);
      } catch {
        if (alive.current && generation.current === token) {
          setError(
            "Notifications unavailable. Refresh to retry; check staff access and the approved Phase 8 database update.",
          );
          setRows([]);
          setUnread(null);
        }
      }
    },
    [userId],
  );
  const refresh = useCallback(
    (notificationIds: readonly string[] = []) => {
      if (!alive.current) return Promise.resolve();
      const queued = (pending.current ??= new Set<string>());
      for (const id of notificationIds) queued.add(id);
      if (!inFlight.current) {
        inFlight.current = Promise.resolve().then(async () => {
          while (alive.current && pending.current !== null) {
            const nextIds = pending.current;
            pending.current = null;
            await loadSnapshot(nextIds);
          }
          inFlight.current = null;
        });
      }
      return inFlight.current;
    },
    [loadSnapshot],
  );
  useEffect(() => {
    alive.current = true;
    seen.current.clear();
    void refresh();
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        invalidate();
        setRows([]);
        setUnread(null);
        toast.dismiss();
        closeNotificationAudio();
      }
    });
    const conversation = (e: Event) => {
      activeConversation.current = (e as CustomEvent<string | null>).detail;
    };
    window.addEventListener("skyrun-active-conversation", conversation);
    return () => {
      invalidate();
      data.subscription.unsubscribe();
      window.removeEventListener("skyrun-active-conversation", conversation);
      toast.dismiss();
      closeNotificationAudio();
    };
  }, [refresh, invalidate]);
  const audioReady = unread !== null;
  useEffect(() => {
    if (!preferences.sound || !audioReady) return;
    const unlock = () => {
      void unlockNotificationAudio();
    };
    const onMouseDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") unlock();
    };
    const onTouchUp = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") unlock();
    };
    // WebKit grants touch activation on release. Later taps can resume interrupted audio.
    window.addEventListener("pointerdown", onMouseDown);
    window.addEventListener("pointerup", onTouchUp);
    window.addEventListener("keydown", unlock);
    return () => {
      window.removeEventListener("pointerdown", onMouseDown);
      window.removeEventListener("pointerup", onTouchUp);
      window.removeEventListener("keydown", unlock);
    };
  }, [preferences.sound, audioReady]);
  useAdminRefresh(["notifications"], (_resync, notificationIds) => refresh(notificationIds));
  const action = async (kind: string, id?: string, prefs?: NotificationPreferences) => {
    if (mutating.current) return false;
    mutating.current = true;
    try {
      const result =
        kind === "unread" && id
          ? await supabase.rpc("phase10d_notification_unread", { _id: id })
          : await supabase.rpc("phase8_user_action", {
              _action: kind,
              _id: id ?? null,
              _through: through,
              _preferences: prefs ?? null,
            });
      if (result.error) throw Error();
      await refresh();
      return true;
    } catch {
      setError("Could not save notification changes. Your entries are preserved; retry safely.");
      return false;
    } finally {
      mutating.current = false;
    }
  };
  return (
    <Context.Provider value={{ rows, unread, through, preferences, error, refresh, action }}>
      {children}
      <Toaster closeButton position="bottom-right" />
    </Context.Provider>
  );
}
export function NotificationBell() {
  const state = useNotifications();
  return (
    <a
      href={adminHref("/admin/m/notifications")}
      aria-label={
        state?.unread === null
          ? "Notifications unavailable"
          : `Notifications${state?.unread ? `, ${state.unread} unread` : ""}`
      }
      title={state?.error || "Notifications"}
      className="relative rounded-xl p-2 text-muted-foreground hover:bg-muted"
    >
      <Bell className="size-5" aria-hidden="true" />
      {Boolean(state?.unread) && (
        <span className="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1.5 text-xs font-bold text-white">
          {state!.unread! > 99 ? "99+" : state!.unread}
        </span>
      )}
      {state?.error && <span className="absolute right-0 top-0 text-xs">!</span>}
    </a>
  );
}
