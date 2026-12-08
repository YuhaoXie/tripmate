"use client";
import type { Destination } from "./types";

const DK = "tripmate.destinations.v1";
const SK = "tripmate.settings.v1";

export interface Settings {
  keyMode: "site" | "user";
  userKey: string;
  accessCode: string;
}
export interface ServerConfig {
  siteKey: boolean;
  accessCode: boolean;
  userKeys: boolean;
  googleServer: boolean;
  model: string;
  provider: "anthropic" | "deepseek" | null;
}

export function loadDestinations(): Destination[] {
  try {
    return JSON.parse(localStorage.getItem(DK) || "[]");
  } catch {
    return [];
  }
}
export function saveDestinations(list: Destination[]) {
  try {
    localStorage.setItem(DK, JSON.stringify(list));
    return true;
  } catch {
    return false; // storage full or blocked
  }
}
export function loadSettings(): Settings {
  try {
    return { keyMode: "site", userKey: "", accessCode: "", ...JSON.parse(localStorage.getItem(SK) || "{}") };
  } catch {
    return { keyMode: "site", userKey: "", accessCode: "" };
  }
}
export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SK, JSON.stringify(s));
  } catch {}
}

export function headersFor(s: Settings): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (s.keyMode === "user" && s.userKey) h["x-user-api-key"] = s.userKey;
  if (s.keyMode === "site" && s.accessCode) h["x-access-code"] = s.accessCode;
  return h;
}

export async function postJSON<T>(path: string, body: unknown, s: Settings): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: headersFor(s), body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || `请求失败（${r.status}）`);
  return j as T;
}

/** POST and read a Server-Sent Events stream; resolves with the final {type:"done"} event. */
export async function postSSE<T>(path: string, body: unknown, s: Settings, onEvent: (e: any) => void, signal?: AbortSignal): Promise<T> {
  const r = await fetch(path, { method: "POST", headers: headersFor(s), body: JSON.stringify(body), signal });
  if (!r.ok || !r.body) {
    const j = await r.json().catch(() => ({}));
    throw new Error(j.message || `请求失败（${r.status}）`);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let done: T | null = null;
  for (;;) {
    const { value, done: end } = await reader.read();
    if (end) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, i);
      buf = buf.slice(i + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const ev = JSON.parse(line.slice(6));
      if (ev.type === "error") throw new Error(ev.message);
      if (ev.type === "done") done = ev as T;
      else onEvent(ev);
    }
  }
  if (!done) throw new Error("连接中断了，请再试一次（如果部署在 Vercel，检查函数最长运行时间设置）。");
  return done;
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseYmd = (s: string) => {
  const [a, b, c] = s.split("-").map(Number);
  return new Date(a, b - 1, c);
};
export function dateRange(a: string, b: string) {
  const out: string[] = [];
  if (!a || !b || a > b) return out;
  for (let d = parseYmd(a); ymd(d) <= b && out.length < 60; d.setDate(d.getDate() + 1)) out.push(ymd(d));
  return out;
}
export const WD = "日一二三四五六";
export const md = (s: string) => {
  const d = parseYmd(s);
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WD[d.getDay()]}`;
};
export const toH = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || "");
  return m ? +m[1] + +m[2] / 60 : null;
};
export const hm = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
export const dur = (h: number) => (h >= 1 ? `${Math.round(h * 10) / 10} 小时` : `${Math.round(h * 60)} 分钟`);
