// In-app updates: new APKs are published as GitHub Releases (tag app-v<build>) by the CI build.
// The app checks the latest release, downloads the APK and hands it to Android's installer.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as FS from "expo-file-system/legacy";
import * as IntentLauncher from "expo-intent-launcher";
import { useSyncExternalStore } from "react";
import { Linking, Platform } from "react-native";
import type { Signal } from "./ai";

const REPO = "YuhaoXie/tripmate";
const LAST_CHECK = "tripmate.update.lastCheck.v1";
const AUTO_EVERY = 3 * 3600_000;

const extra = (Constants.expoConfig?.extra || {}) as Record<string, string>;
/** CI run number this APK was built from (0 for local/dev builds). */
export const CURRENT_BUILD = Number(extra.buildNumber) || 0;
export const CURRENT_VERSION = `${Constants.expoConfig?.version || ""}${CURRENT_BUILD ? ` (${CURRENT_BUILD})` : ""}`;

export interface Release {
  build: number;
  name: string;
  notes: string;
  date: string;
  url: string;
  page: string;
  size: number;
}

export interface UpdateState {
  checking: boolean;
  checkedAt?: number;
  latest?: Release;
  error?: string;
  /** 0..1 while downloading. */
  progress?: number;
  /** Local file of a finished download. */
  file?: string;
}

let state: UpdateState = { checking: false };
const subs = new Set<() => void>();
const set = (p: Partial<UpdateState>) => {
  state = { ...state, ...p };
  subs.forEach((f) => f());
};
export const useUpdate = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
  );
export const hasUpdate = (s: UpdateState = state) => !!s.latest && s.latest.build > CURRENT_BUILD && CURRENT_BUILD > 0;

/** Ask GitHub for the newest release. `auto` checks are throttled to one every few hours. */
export async function checkUpdate(auto = false): Promise<UpdateState> {
  if (Platform.OS === "web" || state.checking) return state;
  if (auto) {
    const last = Number(await AsyncStorage.getItem(LAST_CHECK).catch(() => null)) || 0;
    if (Date.now() - last < AUTO_EVERY && state.latest) return state;
  }
  set({ checking: true, error: undefined });
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } });
    if (res.status === 404) throw new Error("还没有可下载的版本（或者发布页面暂时不能访问）");
    if (res.status === 403) throw new Error("检查太频繁了，请过一会儿再试");
    if (!res.ok) throw new Error(`检查失败（${res.status}）`);
    const r = await res.json();
    const build = Number(String(r.tag_name || "").match(/app-v(\d+)/)?.[1]) || 0;
    const apk = (r.assets || []).find((a: any) => /\.apk$/i.test(a.name));
    if (!build || !apk) throw new Error("最新版本里没有安装包");
    const latest: Release = {
      build,
      name: r.name || `TripMate ${build}`,
      notes: String(r.body || "").trim(),
      date: r.published_at || "",
      url: apk.browser_download_url,
      page: r.html_url,
      size: apk.size || 0,
    };
    AsyncStorage.setItem(LAST_CHECK, String(Date.now())).catch(() => {});
    set({ checking: false, checkedAt: Date.now(), latest });
  } catch (e: any) {
    const msg = e?.message?.includes("Network") ? "连不上 GitHub，检查一下网络（国内网络可能需要多试几次）" : e?.message || String(e);
    set({ checking: false, error: msg });
  }
  return state;
}

const apkPath = (build: number) => `${FS.cacheDirectory}TripMate-${build}.apk`;

/** Download the latest APK (reusing a finished earlier download). Reports 0..1 progress. */
export async function downloadUpdate(onProgress?: (p: number) => void, signal?: Signal): Promise<string> {
  const rel = state.latest;
  if (!rel) throw new Error("请先检查更新");
  const path = apkPath(rel.build);
  const info = await FS.getInfoAsync(path).catch(() => null);
  if (info?.exists && (!rel.size || (info as any).size === rel.size)) {
    set({ file: path, progress: 1 });
    return path;
  }
  set({ progress: 0, file: undefined });
  // Remove older downloads first: each APK is about 100 MB.
  const dir = await FS.readDirectoryAsync(FS.cacheDirectory!).catch(() => [] as string[]);
  await Promise.all(dir.filter((n) => /^TripMate-\d+\.apk$/.test(n)).map((n) => FS.deleteAsync(FS.cacheDirectory + n, { idempotent: true })));
  let lastPct = -1;
  const dl = FS.createDownloadResumable(rel.url, path, {}, (d) => {
    const total = d.totalBytesExpectedToWrite > 0 ? d.totalBytesExpectedToWrite : rel.size;
    const p = total ? d.totalBytesWritten / total : 0;
    const pct = Math.floor(p * 100);
    if (pct !== lastPct) {
      lastPct = pct;
      set({ progress: p });
      onProgress?.(p);
    }
  });
  if (signal) signal.onabort = () => void dl.pauseAsync().catch(() => {});
  try {
    const r = await dl.downloadAsync();
    if (signal?.aborted) throw Object.assign(new Error("已取消"), { status: -1 });
    if (!r || r.status < 200 || r.status >= 300) throw new Error(`下载失败（${r?.status ?? "无响应"}）`);
    set({ file: path, progress: 1 });
    return path;
  } catch (e) {
    set({ progress: undefined });
    await FS.deleteAsync(path, { idempotent: true }).catch(() => {});
    throw e;
  }
}

/** Open Android's installer for a downloaded APK. The first time, Android asks to allow installs from TripMate. */
export async function installUpdate(path = state.file) {
  if (!path) throw new Error("安装包还没下载好");
  const uri = await FS.getContentUriAsync(path);
  await IntentLauncher.startActivityAsync("android.intent.action.VIEW", {
    data: uri,
    flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
    type: "application/vnd.android.package-archive",
  });
}

/** Fallback: let the browser download the APK. */
export const openInBrowser = () => state.latest && Linking.openURL(state.latest.url);
export const openReleasePage = () => Linking.openURL(state.latest?.page || `https://github.com/${REPO}/releases`);
