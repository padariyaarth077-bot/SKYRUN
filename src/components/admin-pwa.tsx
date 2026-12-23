import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useRouter } from "@tanstack/react-router";
import { BellRing, Download, RefreshCw, Smartphone } from "lucide-react";
import { z } from "zod";
import { ADMIN_DASH_PATH } from "@/lib/admin-routes";
import { pwaPath, pwaRelease } from "@/lib/admin-pwa";
import { pwaAction, pushOwnerKey, removeLocalPush } from "@/lib/admin-pwa-client";
import { supabase } from "@/integrations/supabase/client";
import { useNotifications } from "@/components/notification-context";

type InstallPrompt = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: string }>;
};
type Release = Pick<typeof pwaRelease, "build" | "minimum" | "date" | "notes">;
const releaseSchema = z.object({
  build: z.number().int(),
  minimum: z.number().int(),
  date: z.string(),
  notes: z.string(),
});
type Pwa = {
  registration: ServiceWorkerRegistration | undefined;
  latest: Release | undefined;
  checked: Date | undefined;
  activeWorkerBuild: number | null;
  appliedBuild: number | null;
  installed: boolean;
  install: (() => Promise<void>) | undefined;
  check: () => Promise<void>;
  finishUpdate: (() => Promise<void>) | undefined;
  status: string;
};
const PwaContext = createContext<Pwa | null>(null);
const appliedBuildKey = "skyrun-admin-applied-build";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-semibold disabled:opacity-60";

const workerNeedsUpdate = (build: number | null, waiting: ServiceWorker | null | undefined) =>
  build === null ? Boolean(waiting) : build < pwaRelease.build;

function readWorkerBuild(worker: ServiceWorker | null) {
  if (!worker) return Promise.resolve(null);
  return new Promise<number | null>((resolve) => {
    const channel = new MessageChannel();
    const timeout = window.setTimeout(() => {
      channel.port1.close();
      resolve(null);
    }, 1200);
    channel.port1.onmessage = ({ data }) => {
      window.clearTimeout(timeout);
      channel.port1.close();
      resolve(typeof data === "number" && Number.isSafeInteger(data) ? data : null);
    };
    try {
      worker.postMessage({ type: "GET_BUILD" }, [channel.port2]);
    } catch {
      window.clearTimeout(timeout);
      channel.port1.close();
      resolve(null);
    }
  });
}

export function AdminPwaProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [registration, setRegistration] = useState<ServiceWorkerRegistration>();
  const [latest, setLatest] = useState<Release>();
  const [waiting, setWaiting] = useState<ServiceWorker>();
  const [checked, setChecked] = useState<Date>();
  const [activeWorkerBuild, setActiveWorkerBuild] = useState<number | null>(null);
  const [appliedBuild, setAppliedBuild] = useState<number | null>(null);
  const [status, setStatus] = useState("");
  const [later, setLater] = useState(0);
  const [prompt, setPrompt] = useState<InstallPrompt>();
  const [installed, setInstalled] = useState(false);
  const dirty = useRef(false);
  const applyRequested = useRef(false);
  const expectedWorkerBuild = useRef<number | undefined>(undefined);
  const recovery = useRef<number | undefined>(undefined);
  const router = useRouter();
  const unread = useNotifications()?.unread;

  useEffect(() => {
    if (!pwaRelease.enabled || !("serviceWorker" in navigator)) return;
    let current: ServiceWorkerRegistration | undefined;
    let alive = true;
    const display = window.matchMedia("(display-mode: standalone)");
    const checkInstalled = () =>
      setInstalled(
        display.matches || (navigator as Navigator & { standalone?: boolean }).standalone === true,
      );
    checkInstalled();
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setPrompt(event as InstallPrompt);
    };
    const installedEvent = () => {
      setInstalled(true);
      setPrompt(undefined);
    };
    const observeWorker = () => {
      const worker = current?.installing;
      worker?.addEventListener("statechange", () => {
        if (alive && current?.waiting) setWaiting(current.waiting);
      });
    };
    const readActiveBuild = async () => {
      const build = await readWorkerBuild(navigator.serviceWorker.controller);
      if (alive) setActiveWorkerBuild(build);
      return build;
    };
    const changed = async () => {
      setWaiting(undefined);
      const build = await readActiveBuild();
      if (!applyRequested.current) return;
      applyRequested.current = false;
      window.clearTimeout(recovery.current);
      const expected = expectedWorkerBuild.current;
      expectedWorkerBuild.current = undefined;
      if (dirty.current) {
        setStatus("The update is ready. Save your work and reopen the app.");
      } else if (build !== null && build === expected) {
        sessionStorage.setItem(appliedBuildKey, String(build));
        window.location.reload();
      } else {
        setStatus("The new service worker could not be verified. Keep working and check again.");
      }
    };
    const observeEdits = (event: Event) => {
      const target = event.target;
      if (
        target instanceof Element &&
        !target.closest("[data-pwa-controls]") &&
        target.matches("input, textarea, select, [contenteditable]")
      )
        dirty.current = true;
    };
    const observeActions = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || target.closest("[data-pwa-controls]")) return;
      const action = target.closest("button,[role=button]");
      if (
        event.type === "submit" ||
        (action &&
          /\b(save|send|approve|confirm|pay|record|resend|retry|mark|post|create|remove|accept|reject|cancel|delete)\b/i.test(
            action.getAttribute("aria-label") ?? action.textContent ?? "",
          ))
      )
        dirty.current = true;
    };
    const ensureOwner = async () => {
      const previous = localStorage.getItem(pushOwnerKey);
      if (previous !== userId && (await current?.pushManager?.getSubscription()))
        await removeLocalPush();
    };
    window.addEventListener("beforeinstallprompt", capturePrompt);
    window.addEventListener("appinstalled", installedEvent);
    display.addEventListener("change", checkInstalled);
    navigator.serviceWorker.addEventListener("controllerchange", changed);
    document.addEventListener("input", observeEdits, true);
    document.addEventListener("change", observeEdits, true);
    document.addEventListener("click", observeActions, true);
    document.addEventListener("submit", observeActions, true);
    void navigator.serviceWorker
      .register(pwaPath + "/worker.js", { scope: ADMIN_DASH_PATH, updateViaCache: "none" })
      .then(async (registered) => {
        if (!alive) return;
        current = registered;
        registered.addEventListener("updatefound", observeWorker);
        observeWorker();
        setWaiting(registered.waiting ?? undefined);
        await ensureOwner();
        if (!registered.active) await navigator.serviceWorker.ready;
        if (alive) setRegistration(registered);
        const build = await readActiveBuild();
        const applied = sessionStorage.getItem(appliedBuildKey);
        if (alive && applied) {
          sessionStorage.removeItem(appliedBuildKey);
          if (applied === String(pwaRelease.build) && build === pwaRelease.build) {
            setAppliedBuild(build);
            setStatus(`Update applied and verified on this device: build ${build}.`);
          } else {
            setStatus("The app update could not be confirmed after reopening. Check again online.");
          }
        }
      })
      .catch(() => {
        if (alive) setStatus("App setup is unavailable. Reconnect and reopen Settings to retry.");
      });
    const { data: auth } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") queueMicrotask(() => void removeLocalPush().catch(() => {}));
    });
    return () => {
      alive = false;
      window.clearTimeout(recovery.current);
      current?.removeEventListener("updatefound", observeWorker);
      auth.subscription.unsubscribe();
      window.removeEventListener("beforeinstallprompt", capturePrompt);
      window.removeEventListener("appinstalled", installedEvent);
      display.removeEventListener("change", checkInstalled);
      navigator.serviceWorker.removeEventListener("controllerchange", changed);
      document.removeEventListener("input", observeEdits, true);
      document.removeEventListener("change", observeEdits, true);
      document.removeEventListener("click", observeActions, true);
      document.removeEventListener("submit", observeActions, true);
    };
  }, [userId]);

  const check = useCallback(async () => {
    if (!pwaRelease.enabled || !navigator.onLine) return;
    setStatus("Checking for updates…");
    let release: Release | undefined;
    try {
      const response = await fetch(pwaPath + "/release.json", {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) throw Error();
      release = releaseSchema.parse(await response.json());
      setLatest(release);
      setChecked(new Date());
    } catch {
      setStatus("Update check unavailable. Keep working and retry when connected.");
      return;
    }
    try {
      if (!registration?.waiting) await registration?.update();
      if (registration?.waiting) setWaiting(registration.waiting);
    } catch {
      setStatus(
        release.build > pwaRelease.build
          ? "A newer version was found, but its download did not finish. Tap Check again."
          : "Update check unavailable. Keep working and retry when connected.",
      );
      return;
    }
    const workerBuild = await readWorkerBuild(navigator.serviceWorker.controller);
    setActiveWorkerBuild(workerBuild);
    if (
      release.build > pwaRelease.build ||
      (release.build === pwaRelease.build && workerNeedsUpdate(workerBuild, registration?.waiting))
    ) {
      setStatus(
        !registration
          ? "A newer version was found, but this app has no active update registration yet. Reopen the app online."
          : registration.waiting
            ? `Build ${release.build} is ready. Finish the update when you have saved your work.`
            : registration.installing
              ? `Build ${release.build} was found. Its service worker is installing; check again shortly.`
              : `Build ${release.build} was advertised, but an updated service worker is not ready. Check again shortly.`,
      );
    } else if (release.build === pwaRelease.build && workerBuild === pwaRelease.build) {
      setStatus(`Up to date and verified on this device: build ${pwaRelease.build}.`);
    } else if (release.build < pwaRelease.build) {
      setStatus("The release check is behind the running app. Update status is not confirmed.");
    } else {
      setStatus(
        "The app build and active service worker do not match yet. Update status is not confirmed.",
      );
    }
  }, [registration]);

  useEffect(() => {
    if (!pwaRelease.enabled) return;
    const resume = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) return;
      void check();
      void router.invalidate();
      window.dispatchEvent(new Event("skyrun-admin-resume"));
    };
    void check();
    const timer = window.setInterval(
      () => {
        if (document.visibilityState === "visible") void check();
      },
      5 * 60 * 1000,
    );
    window.addEventListener("online", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [check, router]);

  useEffect(() => {
    if (pwaRelease.enabled && typeof unread === "number")
      void navigator.setAppBadge?.(unread).catch(() => {});
  }, [unread]);

  const install = prompt
    ? async () => {
        await prompt.prompt();
        await prompt.userChoice;
        setPrompt(undefined);
      }
    : undefined;
  if (!pwaRelease.enabled) return children;
  const apply = async () => {
    if (dirty.current) {
      setStatus("Save your work, then reopen the app to apply the update.");
      return;
    }
    if (!waiting || !latest || applyRequested.current) return;
    applyRequested.current = true;
    setStatus("Preparing the update…");
    const build = await readWorkerBuild(waiting);
    if (build !== latest.build || waiting !== registration?.waiting || dirty.current) {
      applyRequested.current = false;
      setStatus(
        dirty.current
          ? "Save your work, then reopen the app to apply the update."
          : "The waiting service worker changed. Check for updates and try again.",
      );
      return;
    }
    expectedWorkerBuild.current = build;
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close();
      if (data === "close-other-windows") {
        applyRequested.current = false;
        window.clearTimeout(recovery.current);
        setStatus("Close other Skyrun Admin windows after saving their work, then try again.");
      }
    };
    recovery.current = window.setTimeout(() => {
      channel.port1.close();
      applyRequested.current = false;
      setStatus("The update did not finish. Keep working or try again.");
    }, 12000);
    try {
      waiting.postMessage({ type: "APPLY_UPDATE" }, [channel.port2]);
    } catch {
      channel.port1.close();
      window.clearTimeout(recovery.current);
      applyRequested.current = false;
      setStatus("The waiting service worker changed. Check for updates and try again.");
    }
  };
  const repairWorker =
    latest?.build === pwaRelease.build && workerNeedsUpdate(activeWorkerBuild, waiting);
  const hasUpdate = (latest?.build ?? 0) > pwaRelease.build || repairWorker;
  const required = (latest?.minimum ?? 0) > pwaRelease.build;
  return (
    <PwaContext.Provider
      value={{
        registration,
        latest,
        checked,
        activeWorkerBuild,
        appliedBuild,
        installed,
        install,
        check: () => {
          setLater(0);
          return check();
        },
        finishUpdate: repairWorker && waiting ? apply : undefined,
        status,
      }}
    >
      {hasUpdate && (required || later !== latest?.build) && (
        <aside
          data-pwa-controls
          role="status"
          aria-label="App update"
          className="relative z-30 flex flex-wrap items-center justify-between gap-2 border-b border-primary/20 bg-accent px-4 py-2 text-sm lg:ml-60"
        >
          <div>
            <strong>{required ? "Required app update" : "Update available"}</strong>
            <p>
              {status ||
                (waiting
                  ? `Build ${latest?.build} is ready to install.`
                  : `Build ${latest?.build} was released. Preparing the app update…`)}
            </p>
          </div>
          <div className="flex gap-2">
            {waiting ? (
              <button className={buttonClass} onClick={() => void apply()}>
                Update now
              </button>
            ) : (
              <button className={buttonClass} onClick={() => void check()}>
                Check again
              </button>
            )}
            {!required && (
              <button className={buttonClass} onClick={() => setLater(latest?.build ?? 0)}>
                Later
              </button>
            )}
          </div>
        </aside>
      )}
      {children}
    </PwaContext.Provider>
  );
}

const deviceList = z.object({
  devices: z.array(z.object({ id: z.string(), label: z.string(), currentSession: z.boolean() })),
  publicKey: z.string().nullable(),
  mode: z.enum(["mock", "live", "disabled"]),
});

export function AdminPwaSettings({ userId }: { userId: string }) {
  const pwa = useContext(PwaContext);
  const [data, setData] = useState<z.infer<typeof deviceList>>();
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(
    "unsupported",
  );
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const hasPwa = pwa !== null;
  const reload = useCallback(
    async () => setData(deviceList.parse(await pwaAction({ action: "list" }))),
    [],
  );
  useEffect(() => {
    if (!hasPwa) return;
    setPermission(typeof Notification === "undefined" ? "unsupported" : Notification.permission);
    void reload().catch(() =>
      setMessage("Device settings are unavailable. Check your connection and try again."),
    );
    // The provider state changes when it checks for software updates.
  }, [hasPwa, reload]);
  if (!pwa) return null;
  const device = data?.devices.find((record) => record.currentSession);
  const run = async (operation: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      await operation();
      await reload();
    } catch (error) {
      setMessage(
        error instanceof Error && error.message === "Update Skyrun Admin before continuing."
          ? error.message
          : "Could not complete that device action. Check permissions and try again.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const enable = () =>
    run(async () => {
      const registration = pwa.registration;
      if (
        !registration?.pushManager ||
        !data?.publicKey ||
        typeof Notification === "undefined" ||
        Notification.permission === "denied"
      )
        return;
      const next = await Notification.requestPermission();
      setPermission(next);
      if (next !== "granted") return;
      let subscription = await registration.pushManager.getSubscription();
      if (subscription && localStorage.getItem(pushOwnerKey) !== userId) {
        await removeLocalPush();
        subscription = null;
      }
      subscription ??= await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: data.publicKey,
      });
      try {
        await pwaAction({
          action: "register",
          label: pwa.installed ? "Installed Skyrun app" : "This browser",
          subscription: subscription.toJSON(),
        });
        localStorage.setItem(pushOwnerKey, userId);
      } catch (error) {
        await subscription.unsubscribe().catch(() => {});
        throw error;
      }
      setMessage("Notifications enabled for this device.");
    });
  const remove = (id: string, current: boolean) =>
    run(async () => {
      await pwaAction({ action: "revoke", device: id });
      if (current) await removeLocalPush();
      setMessage("Device notifications disabled.");
    });
  return (
    <div data-pwa-controls className="mt-6 grid gap-4 xl:grid-cols-2">
      <section
        className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6"
        aria-labelledby="pwa-setup-title"
      >
        <h2 id="pwa-setup-title" className="flex items-center gap-2 text-lg font-semibold">
          <Smartphone className="size-5 text-primary" aria-hidden="true" />
          Install Skyrun App
        </h2>
        <p className="text-sm text-muted-foreground">
          {pwa.installed
            ? "Running as an installed app."
            : "On iPhone, use Share → Add to Home Screen, then launch Skyrun from its icon. On Android, use Install app in your browser menu."}
        </p>
        {pwa.install && (
          <button className={buttonClass} onClick={() => void pwa.install?.()}>
            <Download className="size-4" aria-hidden="true" /> Install Skyrun App
          </button>
        )}
        <p className="text-sm">
          Permission <strong>{permission}</strong> · Current device{" "}
          <strong>{device ? "Enabled" : "Off"}</strong>
        </p>
        {data?.mode === "mock" && (
          <p className="text-sm text-muted-foreground">
            Isolated preview. Provider delivery is simulated.
          </p>
        )}
        {permission === "denied" && (
          <p className="text-sm">
            Allow notifications in your browser or device settings before enabling them here.
          </p>
        )}
        {!device && (
          <button
            className={buttonClass}
            onClick={() => void enable()}
            disabled={
              busy ||
              !data?.publicKey ||
              !pwa.registration?.active ||
              permission === "denied" ||
              permission === "unsupported"
            }
          >
            <BellRing className="size-4" aria-hidden="true" />
            Enable notifications
          </button>
        )}
        {device && (
          <div className="flex flex-wrap gap-2">
            <button
              className={buttonClass}
              onClick={() => void remove(device.id, true)}
              disabled={busy}
            >
              Disable notifications for this device
            </button>
            <button
              className={buttonClass}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await pwaAction({ action: "test", device: device.id });
                  setMessage("Test notification queued.");
                })
              }
            >
              Test notification
            </button>
          </div>
        )}
        {data?.devices.some((record) => !record.currentSession) && (
          <ul className="space-y-2">
            {data.devices
              .filter((record) => !record.currentSession)
              .map((record) => (
                <li className="flex flex-wrap items-center gap-2 text-sm" key={record.id}>
                  <span>{record.label}</span>
                  <button
                    className={buttonClass}
                    disabled={busy}
                    onClick={() => void remove(record.id, false)}
                  >
                    Remove device
                  </button>
                </li>
              ))}
          </ul>
        )}
        <a className="text-sm font-medium text-primary underline" href="#notification-sound">
          Notification sound settings
        </a>
        {message && (
          <p role="status" className="text-sm">
            {message}
          </p>
        )}
      </section>
      <section
        className="min-w-0 space-y-3 rounded-2xl border border-border bg-card p-4 sm:p-6"
        aria-labelledby="pwa-updates-title"
      >
        <h2 id="pwa-updates-title" className="flex items-center gap-2 text-lg font-semibold">
          <RefreshCw className="size-5 text-primary" aria-hidden="true" />
          App updates
        </h2>
        <dl className="grid grid-cols-[1fr_auto] gap-2 text-sm">
          <dt>Current build</dt>
          <dd>{pwaRelease.build}</dd>
          <dt>Active service worker</dt>
          <dd>{pwa.activeWorkerBuild ?? "Unverified"}</dd>
          <dt>Latest build</dt>
          <dd>{pwa.latest?.build ?? "—"}</dd>
          <dt>On this device</dt>
          <dd>
            {pwa.appliedBuild === pwaRelease.build
              ? "Update applied and verified"
              : pwa.activeWorkerBuild === pwaRelease.build
                ? "App and worker match"
                : "Not verified"}
          </dd>
          <dt>Release date</dt>
          <dd>{pwa.latest?.date ?? pwaRelease.date}</dd>
          <dt>Last check</dt>
          <dd>{pwa.checked?.toLocaleTimeString() ?? "Pending"}</dd>
          <dt>Automatic checks</dt>
          <dd>{pwa.registration ? "On" : "Pending"}</dd>
        </dl>
        <div className="flex flex-wrap gap-2">
          <button className={buttonClass} onClick={() => void pwa.check()}>
            Check for updates
          </button>
          {pwa.finishUpdate && (
            <button className={buttonClass} onClick={() => void pwa.finishUpdate?.()}>
              Finish update
            </button>
          )}
        </div>
        {pwa.status && (
          <p role="status" className="text-sm">
            {pwa.status}
          </p>
        )}
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            What’s new in this release
          </summary>
          <p className="mt-2 text-sm text-muted-foreground">
            Build {pwa.latest?.build ?? pwaRelease.build} · {pwa.latest?.notes ?? pwaRelease.notes}
          </p>
        </details>
      </section>
    </div>
  );
}
