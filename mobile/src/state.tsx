// App-wide state: saved destinations, settings, and which map to use (高德 inside China, Google elsewhere).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform } from "react-native";
import { KEYS } from "./lib/config";
import { detectRegion } from "./lib/region";
import { DEFAULT_SETTINGS, loadDestinations, loadSettings, saveDestinations, saveSettings, type Settings } from "./lib/store";
import type { Destination } from "./lib/types";

interface Ctx {
  ready: boolean;
  list: Destination[];
  upsert: (d: Destination) => void;
  remove: (id: string) => void;
  replaceAll: (l: Destination[]) => void;
  settings: Settings;
  setSettings: (s: Settings) => void;
  /** Effective AI key: the user's own, else one built into this APK (if any). Empty = demo mode. */
  aiKey: string;
  region: { inChina: boolean; country: string } | null;
  mapProvider: "google" | "amap";
}

const AppCtx = createContext<Ctx>(null as any);
export const useApp = () => useContext(AppCtx);

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [list, setList] = useState<Destination[]>([]);
  const [settings, setSettingsState] = useState<Settings>(DEFAULT_SETTINGS);
  const [region, setRegion] = useState<Ctx["region"]>(null);
  const loaded = useRef(false);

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
      remove: (id) => setList((l) => l.filter((x) => x.id !== id)),
      replaceAll: setList,
      settings,
      setSettings,
      aiKey: settings.aiKey.trim() || KEYS.defaultDeepseek,
      region,
      mapProvider: settings.map === "auto" ? auto : settings.map,
    };
  }, [ready, list, settings, setSettings, region]);

  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
