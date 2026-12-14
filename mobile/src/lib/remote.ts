// Client for the TripMate server (Cloudflare): long AI tasks run there, so the phone can leave the app,
// lock the screen or lose the network. The server sends a push notification when a task is done.
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { KEYS } from "./config";
import type { JobInput } from "./jobs";

const PENDING = "tripmate.remoteJobs.v1";

export interface Pending {
  /** App job id (e.g. "plan:abc"). */
  id: string;
  /** Server task id. */
  taskId: string;
  label: string;
  url: string;
  input: JobInput;
  startedAt: number;
}

export interface TaskStatus {
  status: "queued" | "running" | "waiting" | "paused" | "complete" | "errored" | "terminated" | "unknown";
  output?: any;
  error?: string;
}

export const serverConfigured = () => !!KEYS.serverUrl;

const call = async (path: string, init: RequestInit = {}) => {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(KEYS.serverUrl.replace(/\/$/, "") + path, {
      ...init,
      signal: ctl.signal,
      headers: { "content-type": "application/json", "x-tripmate-token": KEYS.serverToken, ...(init.headers || {}) },
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `服务器出错（${res.status}）`);
    return j;
  } finally {
    clearTimeout(t);
  }
};

let pushToken: string | null | undefined;
/** This phone's FCM token, for the "done" notification (null when push is not set up). */
export async function getPushToken(): Promise<string | null> {
  if (pushToken !== undefined) return pushToken;
  try {
    const t = await Notifications.getDevicePushTokenAsync();
    pushToken = typeof t.data === "string" ? t.data : null;
  } catch {
    pushToken = null;
  }
  return pushToken;
}

export async function submitTask(input: JobInput, aiKey: string, label: string): Promise<string> {
  const r = await call("/tasks", {
    method: "POST",
    body: JSON.stringify({ input, aiKey, label, pushToken: await getPushToken(), tzOffset: new Date().getTimezoneOffset() }),
  });
  return r.id;
}

export const taskStatus = (id: string): Promise<TaskStatus> => call(`/tasks/${id}`);
export const cancelTask = (id: string) => call(`/tasks/${id}/cancel`, { method: "POST" }).catch(() => {});

export async function loadPending(): Promise<Pending[]> {
  try {
    return JSON.parse((await AsyncStorage.getItem(PENDING)) || "[]");
  } catch {
    return [];
  }
}
export const savePending = (l: Pending[]) => AsyncStorage.setItem(PENDING, JSON.stringify(l)).catch(() => {});

// A push from the server arrived while the app is open: check tasks right away.
const pushListeners = new Set<() => void>();
export const onTaskPush = (f: () => void) => (pushListeners.add(f), () => pushListeners.delete(f));
export const emitTaskPush = () => pushListeners.forEach((f) => f());
