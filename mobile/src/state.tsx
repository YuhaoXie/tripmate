// App-wide state: saved destinations, settings, and which map to use (高德 inside China, Google elsewhere).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { router } from "expo-router";
import { Alert, AppState, Platform } from "react-native";
import { makeSignal, setRetryListener } from "./lib/ai";
import { keepAlive, release } from "./lib/background";
import { ensurePermission, notify } from "./lib/notify";
import type { Progress } from "./lib/pipeline";
import { noticeFor, runJobInput, type JobInput } from "./lib/jobs";
import { cancelTask, loadPending, onTaskPush, savePending, serverConfigured, submitTask, taskStatus, type Pending } from "./lib/remote";
import { DAYC } from "./ui/theme";
import type { Category } from "./lib/types";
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
  /** Running on the TripMate server (no need to keep the phone awake). */
  remote?: boolean;
}

export interface TaskSpec {
  /** App job id, e.g. "plan:<destId>". */
  id: string;
  label: string;
  /** Screen the task was started from. */
  url: string;
  input: JobInput;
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
  /** Start a long AI task: on the TripMate server when it is set up (the phone may leave the app), else on the phone. */
  startTask: (spec: TaskSpec) => void;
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
  const activeCount = () => Object.values(jobsRef.current).filter((j) => !j.error && !j.remote).length;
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
  const cancelJob = useCallback((id: string) => {
    signals.current[id]?.abort();
    const p = pendingRef.current.find((x) => x.id === id);
    if (p) {
      cancelTask(p.taskId);
      setPending(pendingRef.current.filter((x) => x !== p));
      putJob(id, null);
    }
  }, []);

  // ---- Results of long tasks (from the phone or the server) are saved here, so they land even if the screen is gone.
  const upsertD = useCallback((d: Destination) => setList((l) => (l.some((x) => x.id === d.id) ? l.map((x) => (x.id === d.id ? d : x)) : [d, ...l])), []);
  const patchD = useCallback(
    (id: string, p: Partial<Destination> | ((d: Destination) => Partial<Destination>)) =>
      setList((l) => l.map((x) => (x.id === id ? { ...x, ...(typeof p === "function" ? p(x) : p), updatedAt: Date.now() } : x))),
    [],
  );
  const applyResult = useCallback((input: JobInput, r: any) => {
    const stamp = { createdAt: Date.now(), updatedAt: Date.now() };
    switch (input.kind) {
      case "recommend":
        upsertD({ ...r, ...stamp });
        setDraft({ msgs: [], brief: null });
        break;
      case "now":
        upsertD({ ...r, ...stamp });
        break;
      case "more":
        patchD(input.destId, (cur) => {
          const cats: Category[] = [...cur.categories];
          const remap: Record<string, string> = {};
          (r.categories as Category[]).forEach((c) => {
            const same = cats.find((x) => x.name === c.name || x.id === c.id);
            if (same) remap[c.id] = same.id;
            else {
              const nc = { ...c, id: cats.some((x) => x.id === c.id) ? c.id + "2" : c.id, color: DAYC[cats.length % DAYC.length] };
              remap[c.id] = nc.id;
              cats.push(nc);
            }
          });
          const names = new Set(cur.items.map((x) => x.name));
          const add = (r.items as Destination["items"]).filter((x) => !names.has(x.name)).map((x) => ({ ...x, category: remap[x.category] || x.category }));
          return { categories: cats, items: [...cur.items, ...add] };
        });
        break;
      case "plan":
        patchD(input.destId, { plan: r.p, routes: r.routes });
        break;
      case "travel":
        patchD(input.destId, (cur) => ({ travel: { ...r, chosen: r.options[0]?.id }, brief: { ...cur.brief, origin: input.origin, adults: input.adults } }));
        break;
    }
    return noticeFor(input, r);
  }, [upsertD, patchD]);

  /** After a result is saved: open it if the user is still on the screen that started it, otherwise tell them. */
  const announce = useCallback((spec: TaskSpec, n: { title: string; body: string; url: string }, quietInBackground: boolean) => {
    if (AppState.currentState === "active" && currentPath === spec.url && n.url !== spec.url) router.replace(n.url as any);
    else if (AppState.currentState === "active" || !quietInBackground) alertUser(n.title, n.body, n.url);
  }, [alertUser]);

  // ---- Server tasks: remembered on the phone until their result has been fetched.
  const pendingRef = useRef<Pending[]>([]);
  const setPending = (l: Pending[]) => {
    pendingRef.current = l;
    savePending(l);
  };
  const remoteStatus = (startedAt: number) => {
    const m = Math.floor((Date.now() - startedAt) / 60000);
    return `服务器正在处理${m ? `（已 ${m} 分钟）` : ""}…可以离开或关掉 App，好了会通知你`;
  };
  const polling = useRef(false);
  const poll = useCallback(async () => {
    if (polling.current || !pendingRef.current.length) return;
    polling.current = true;
    try {
      for (const p of [...pendingRef.current]) {
        let st;
        try {
          st = await taskStatus(p.taskId);
        } catch {
          continue; // offline: try again later
        }
        const spec: TaskSpec = { id: p.id, label: p.label, url: p.url, input: p.input };
        if (st.status === "complete") {
          setPending(pendingRef.current.filter((x) => x.taskId !== p.taskId));
          putJob(p.id, null);
          try {
            announce(spec, applyResult(p.input, st.output), true);
          } catch (e: any) {
            putJob(p.id, { id: p.id, label: p.label, status: "", searches: [], chars: 0, startedAt: p.startedAt, error: "结果保存失败：" + (e?.message || e) });
          }
        } else if (st.status === "errored" && !/[\u4e00-\u9fff]/.test(st.error || "")) {
          // A server problem (limits, crash), not an AI answer such as "密钥无效": do the task on the phone instead.
          setPending(pendingRef.current.filter((x) => x.taskId !== p.taskId));
          putJob(p.id, null);
          runLocalRef.current?.(spec);
        } else if (st.status === "errored" || st.status === "terminated" || st.status === "unknown") {
          setPending(pendingRef.current.filter((x) => x.taskId !== p.taskId));
          const msg = st.status === "terminated" ? "已取消" : st.error || "服务器处理失败，请重试";
          putJob(p.id, { id: p.id, label: p.label, status: "", searches: [], chars: 0, startedAt: p.startedAt, error: msg, remote: true });
          if (st.status !== "terminated") alertUser(`${p.label}失败`, msg, p.url);
        } else {
          const j = jobsRef.current[p.id];
          putJob(p.id, { ...(j || { id: p.id, label: p.label, searches: [], chars: 0, startedAt: p.startedAt }), status: remoteStatus(p.startedAt), remote: true } as Job);
        }
      }
    } finally {
      polling.current = false;
    }
  }, [applyResult, announce, alertUser]);

  useEffect(() => {
    // Resume tasks started before the app was closed; check every few seconds while the app is open.
    loadPending().then((l) => {
      pendingRef.current = [...l, ...pendingRef.current.filter((p) => !l.some((x) => x.taskId === p.taskId))];
      for (const p of pendingRef.current)
        putJob(p.id, { id: p.id, label: p.label, status: remoteStatus(p.startedAt), searches: [], chars: 0, startedAt: p.startedAt, remote: true });
      poll();
    });
    const t = setInterval(() => AppState.currentState === "active" && poll(), 4000);
    const sub = AppState.addEventListener("change", (s) => s === "active" && poll());
    const off = onTaskPush(() => poll());
    return () => {
      clearInterval(t);
      sub.remove();
      off();
    };
  }, [poll]);

  const aiKeyRef = useRef("");
  const runLocalRef = useRef<((spec: TaskSpec) => void) | null>(null);
  const startTask = useCallback((spec: TaskSpec) => {
    if (jobsRef.current[spec.id] && !jobsRef.current[spec.id].error) return;
    const local = () => runLocalRef.current!(spec);
    // Demo mode (no key) and builds without a server run on the phone.
    if (!aiKeyRef.current || !serverConfigured()) return void local();
    const startedAt = Date.now();
    putJob(spec.id, { id: spec.id, label: spec.label, status: "正在交给服务器…", searches: [], chars: 0, startedAt, remote: true });
    ensurePermission();
    submitTask(spec.input, aiKeyRef.current, spec.label)
      .then((taskId) => {
        if (!jobsRef.current[spec.id]) return cancelTask(taskId); // cancelled meanwhile
        setPending([...pendingRef.current, { id: spec.id, taskId, label: spec.label, url: spec.url, input: spec.input, startedAt }]);
        putJob(spec.id, { ...jobsRef.current[spec.id], status: remoteStatus(startedAt) });
      })
      .catch(() => {
        // Server unreachable: do it on the phone instead.
        putJob(spec.id, null);
        local();
      });
  }, []);
  runLocalRef.current = (spec: TaskSpec) =>
      runJob({
        id: spec.id,
        label: spec.label,
        url: spec.url,
        run: (progress, signal) => runJobInput(aiKeyRef.current, spec.input, { onProgress: progress, signal }),
        onDone: (r) => {
          const n = applyResult(spec.input, r);
          if (AppState.currentState === "active" && currentPath === spec.url && n.url !== spec.url) {
            router.replace(n.url as any);
            return;
          }
          return n;
        },
      });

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

  aiKeyRef.current = settings.aiKey.trim();
  const value = useMemo<Ctx>(() => {
    const auto = region?.inChina ? "amap" : "google";
    return {
      ready,
      list,
      upsert: upsertD,
      patch: patchD,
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
      startTask,
      draft,
      setDraft,
      alertUser,
    };
  }, [ready, list, settings, setSettings, region, jobs, runJob, cancelJob, clearJob, startTask, draft, alertUser, upsertD, patchD]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
