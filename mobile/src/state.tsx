// App-wide state: saved destinations, settings, and which map to use (高德 inside China, Google elsewhere).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { router } from "expo-router";
import { Alert, AppState, Platform } from "react-native";
import { makeSignal, setRetryListener } from "./lib/ai";
import { keepAlive, release } from "./lib/background";
import { ensurePermission, notify } from "./lib/notify";
import type { Progress } from "./lib/pipeline";
import type { Brief, ChatMessage, Question } from "./lib/types";
import { KEYS } from "./lib/config";
import { detectRegion } from "./lib/region";
import { DEFAULT_SETTINGS, loadDestinations, loadSettings, saveDestinations, saveSettings, type Settings } from "./lib/store";
import type { Destination } from "./lib/types";

export interface Job {
  id: string;
  label: string;
  status: string;
  searches: string[];
  chars: number;
  startedAt: number;
  error?: string;
}

export interface JobSpec<T> {
  id: string;
  label: string;
  /** Screen that shows the result; used for the notification and to decide whether to notify. */
  url: string;
  run: (progress: Progress, signal: ReturnType<typeof makeSignal>) => Promise<T>;
  /** Save the result; return the notification text (and where it should open). */
  onDone: (r: T) => { title: string; body: string; url?: string } | void;
}

/** The new-trip conversation, kept outside the screen so it survives leaving it. */
export interface Draft {
  msgs: (ChatMessage & { questions?: Question[] })[];
  brief: Brief | null;
}

// Current route, set by a tracker in the layout (used to decide between navigating and notifying).
let currentPath = "/";
export const setCurrentPath = (p: string) => (currentPath = p);
export const getCurrentPath = () => currentPath;

interface Ctx {
  ready: boolean;
  list: Destination[];
  upsert: (d: Destination) => void;
  /** Merge changes into the latest saved copy (safe for results that arrive later). */
  patch: (id: string, p: Partial<Destination> | ((d: Destination) => Partial<Destination>)) => void;
  remove: (id: string) => void;
  replaceAll: (l: Destination[]) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  /** Effective AI key: the user's own, else one built into this APK (if any). Empty = demo mode. */
  aiKey: string;
  region: { inChina: boolean; country: string } | null;
  mapProvider: "google" | "amap";
  jobs: Record<string, Job>;
  runJob: <T>(spec: JobSpec<T>) => Promise<T | undefined>;
  cancelJob: (id: string) => void;
  clearJob: (id: string) => void;
  draft: Draft;
  setDraft: (d: Draft) => void;
  /** Tell the user something while the app may be in the background. */
  alertUser: (title: string, body: string, url: string) => void;
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [list, setList] = useState<Destination[]>([]);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [region, setRegion] = useState<Ctx["region"]>(null);
  const loaded = useRef(false);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const jobsRef = useRef<Record<string, Job>>({});
  const signals = useRef<Record<string, ReturnType<typeof makeSignal>>>({});
  const [draft, setDraft] = useState<Draft>({ msgs: [], brief: null });
  const putJob = (id: string, j: Job | null) => {
    const next = { ...jobsRef.current };
    if (j) next[id] = j;
    else delete next[id];
    jobsRef.current = next;
    setJobs(next);
  };
  const activeCount = () => Object.values(jobsRef.current).filter((j) => !j.error).length;
  const describe = () => {
    const a = Object.values(jobsRef.current).filter((j) => !j.error);
    return a.length ? `${a[0].label}：${a[0].status}` : "完成";
  };
  const alertUser = useCallback((title: string, body: string, url: string) => {
    if (AppState.currentState !== "active") notify(title, body, url);
    else if (currentPath !== url)
      Alert.alert(title, body, [
        { text: "稍后", style: "cancel" },
        { text: "查看", onPress: () => router.push(url as any) },
      ]);
  }, []);
  const runJob = useCallback(async <T,>(spec: JobSpec<T>): Promise<T | undefined> => {
    if (jobsRef.current[spec.id] && !jobsRef.current[spec.id].error) return undefined; // already running
    const sig = makeSignal();
    signals.current[spec.id] = sig;
    putJob(spec.id, { id: spec.id, label: spec.label, status: "准备中…", searches: [], chars: 0, startedAt: Date.now() });
    ensurePermission();
    keepAlive(activeCount, describe);
    try {
      const r = await spec.run((e) => {
        const j = jobsRef.current[spec.id];
        if (!j) return;
        putJob(spec.id, {
          ...j,
          status: e.status ?? (e.chars ? `正在整理…已写出 ${e.chars} 字` : j.status),
          chars: e.chars ?? j.chars,
          searches: e.search ? [...j.searches, e.search].slice(-8) : j.searches,
        });
      }, sig);
      putJob(spec.id, null);
      const msg = spec.onDone(r);
      if (msg) alertUser(msg.title, msg.body, msg.url || spec.url);
      return r;
    } catch (e: any) {
      if (e?.status === -1) putJob(spec.id, null);
      else {
        const j = jobsRef.current[spec.id];
        putJob(spec.id, { ...(j as Job), error: e?.message || String(e) });
        alertUser(`${spec.label}失败`, e?.message || String(e), spec.url);
      }
      return undefined;
    } finally {
      delete signals.current[spec.id];
      if (activeCount() === 0) release();
    }
  }, [alertUser]);
  useEffect(() => {
    setRetryListener(() => {
      const msg = AppState.currentState === "active" ? "网络断了一下，正在重新连接…" : "网络断了一下，回到 TripMate 后会自动继续…";
      for (const j of Object.values(jobsRef.current)) if (!j.error && j.id !== "update") putJob(j.id, { ...j, status: msg });
    });
    return () => {
      setRetryListener(undefined);
    };
  }, []);
  const cancelJob = useCallback((id: string) => signals.current[id]?.abort(), []);
  const clearJob = useCallback((id: string) => putJob(id, null), []);

  useEffect(() => {
    (async () => {
      const [l, s] = await Promise.all([loadDestinations(), loadSettings()]);
      setList(l);
      setSettingsState(s);
      loaded.current = true;
      setReady(true);
    })();
    detectRegion().then(setRegion).catch(() => setRegion({ inChina: false, country: "" }));
  }, []);

  useEffect(() => {
    if (loaded.current) saveDestinations(list);
  }, [list]);

  const setSettings = useCallback((s: Settings) => {
    setSettingsState(s);
    saveSettings(s);
  }, []);

  // 高德 needs the user's privacy consent before its SDK may run (AMap compliance rule).
  useEffect(() => {
    if (Platform.OS !== "android" || !settings.amapPrivacy) return;
    import("expo-gaode-map")
      .then(({ ExpoGaodeMapModule }) => {
        const m: any = ExpoGaodeMapModule;
        m.setPrivacyConfig?.({ hasShow: true, hasContainsPrivacy: true, hasAgree: true, privacyVersion: "1" });
        m.initSDK?.({ webKey: KEYS.amapWeb || undefined });
        m.setLoadWorldVectorMap?.(true);
      })
      .catch(() => {});
  }, [settings.amapPrivacy]);

  const value = useMemo<Ctx>(() => {
    const auto = region?.inChina ? "amap" : "google";
    return {
      ready,
      list,
      upsert: (d) => setList((l) => (l.some((x) => x.id === d.id) ? l.map((x) => (x.id === d.id ? d : x)) : [d, ...l])),
      patch: (id, p) => setList((l) => l.map((x) => (x.id === id ? { ...x, ...(typeof p === "function" ? p(x) : p), updatedAt: Date.now() } : x))),
      remove: (id) => setList((l) => l.filter((x) => x.id !== id)),
      replaceAll: setList,
      settings,
      setSettings,
      aiKey: settings.aiKey.trim(),
      region,
      mapProvider: settings.map === "auto" ? auto : settings.map,
      jobs,
      runJob,
      cancelJob,
      clearJob,
      draft,
      setDraft,
      alertUser,
    };
  }, [ready, list, settings, setSettings, region, jobs, runJob, cancelJob, clearJob, draft, alertUser]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
