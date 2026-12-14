// Minimal client for the Anthropic Messages API format, which both Claude and DeepSeek accept.
// The app calls the AI directly with the user's own key (no server). Streaming is read with
// XMLHttpRequest progress events, which React Native supports, so long jobs show live progress.

import { AppState } from "react-native";

export type Provider = "deepseek" | "anthropic";
export const providerOf = (key: string): Provider => (key.startsWith("sk-ant-") ? "anthropic" : "deepseek");

const ENDPOINT: Record<Provider, string> = {
  deepseek: "https://api.deepseek.com/anthropic/v1/messages",
  anthropic: "https://api.anthropic.com/v1/messages",
};
export const MODEL: Record<Provider, string> = { deepseek: "deepseek-flash", anthropic: "claude-sonnet-5-5" };

/** Lets tests point the app at a mock server. */
let baseOverride: string | null = null;
export const setAIBase = (u: string | null) => (baseOverride = u);

export interface Block {
  type: string;
  text?: string;
  name?: string;
  input?: any;
  citations?: { url?: string; title?: string }[];
  [k: string]: any;
}
export interface Message {
  content: Block[];
  stop_reason: string | null;
}

export class AIError extends Error {
  status: number;
  constructor(message: string, status = 0) {
    super(message);
    this.status = status;
  }
}

function friendly(status: number, body: string) {
  if (status === 401) return "API 密钥无效或已失效，请在设置里检查密钥。";
  if (status === 402) return "API 账户余额不足，请先充值。";
  if (status === 429) return "请求太频繁或额度不足，请稍后再试。";
  if (status >= 500) return "AI 服务繁忙，请稍后再试。";
  if (status === 0) return "网络连接失败，请检查网络后重试。";
  try {
    const j = JSON.parse(body);
    return "请求出错：" + (j.error?.message || j.message || body).slice(0, 200);
  } catch {
    return "请求出错：" + body.slice(0, 200);
  }
}

export interface CallOptions {
  key: string;
  body: Record<string, any>;
  /** Called with each streamed text delta length total, and each server tool use (e.g. a web search query). */
  onText?: (chars: number) => void;
  onToolUse?: (block: Block) => void;
  signal?: { aborted: boolean; onabort?: () => void };
  /** Called before retrying after a dropped connection (attempt = 1, 2, …). */
  onRetry?: (attempt: number) => void;
}

/**
 * One Messages call, retried when the connection drops. Android can cut a long streaming request while the app is in
 * the background (power saving, switching networks); instead of failing, wait until the app is back in front (or a
 * short while) and start the request again.
 */
export async function callMessages(opts: CallOptions): Promise<Message> {
  const MAX = 4;
  for (let attempt = 1; ; attempt++) {
    try {
      return await callOnce(opts);
    } catch (e: any) {
      const retryable = e instanceof AIError && (e.status === 0 || e.status === 429 || e.status >= 500);
      if (!retryable || attempt >= MAX || opts.signal?.aborted) throw e;
      opts.onRetry?.(attempt);
      retryListener?.(attempt);
      await waitForNetwork(attempt * 3000, opts.signal);
      if (opts.signal?.aborted) throw new AIError("已取消", -1);
    }
  }
}

let retryListener: ((attempt: number) => void) | undefined;
/** App-wide hook so running jobs can say that they are reconnecting. */
export const setRetryListener = (f: typeof retryListener) => (retryListener = f);

/** Wait a little; if the app is in the background, wait until it comes back to the front (at most 10 minutes). */
function waitForNetwork(ms: number, signal?: CallOptions["signal"]) {
  return new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      sub?.remove();
      clearTimeout(t1);
      if (t2) clearTimeout(t2);
      resolve();
    };
    let sub: { remove: () => void } | undefined;
    let t2: ReturnType<typeof setTimeout> | undefined;
    const t1 = setTimeout(() => {
      if (AppState.currentState === "active") return finish();
      // Still in the background: try again once the app is opened, or after a while anyway.
      sub = AppState.addEventListener("change", (s) => s === "active" && setTimeout(finish, 1000));
      t2 = setTimeout(finish, 10 * 60 * 1000);
    }, ms);
    if (signal) {
      const prev = signal.onabort;
      signal.onabort = () => {
        prev?.();
        finish();
      };
    }
  });
}

function callOnce(opts: CallOptions): Promise<Message> {
  // No XMLHttpRequest (the TripMate server): a plain, non-streaming request.
  if (typeof XMLHttpRequest === "undefined") return callFetch(opts);
  const p = providerOf(opts.key);
  const base = baseOverride || (globalThis as any).__TRIPMATE_AI_BASE__;
  const url = base ? String(base).replace(/\/$/, "") + "/v1/messages" : ENDPOINT[p];
  const body = { model: MODEL[p], ...opts.body, stream: true };

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("content-type", "application/json");
    xhr.setRequestHeader("x-api-key", opts.key);
    xhr.setRequestHeader("anthropic-version", "2023-06-01");
    xhr.timeout = 15 * 60 * 1000;

    const blocks: Block[] = [];
    const jsonBuf: Record<number, string> = {};
    let stop: string | null = null;
    let seen = 0; // characters of responseText already parsed
    let pending = "";
    let chars = 0;
    let streamError: string | null = null;

    const handle = (ev: any) => {
      switch (ev.type) {
        case "content_block_start":
          blocks[ev.index] = { ...ev.content_block };
          if (blocks[ev.index].type === "text") blocks[ev.index].text = blocks[ev.index].text || "";
          if (ev.content_block?.type?.endsWith("tool_use")) jsonBuf[ev.index] = "";
          break;
        case "content_block_delta": {
          const b = blocks[ev.index];
          if (!b) break;
          const d = ev.delta || {};
          if (d.type === "text_delta") {
            b.text = (b.text || "") + d.text;
            chars += d.text.length;
            opts.onText?.(chars);
          } else if (d.type === "input_json_delta") jsonBuf[ev.index] = (jsonBuf[ev.index] || "") + (d.partial_json || "");
          else if (d.type === "citations_delta" && d.citation) (b.citations = b.citations || []).push(d.citation);
          break;
        }
        case "content_block_stop": {
          const b = blocks[ev.index];
          if (b && jsonBuf[ev.index] !== undefined) {
            try {
              b.input = jsonBuf[ev.index] ? JSON.parse(jsonBuf[ev.index]) : b.input || {};
            } catch {
              b.input = b.input || {};
            }
            if (b.type === "server_tool_use") opts.onToolUse?.(b);
          }
          break;
        }
        case "message_delta":
          if (ev.delta?.stop_reason) stop = ev.delta.stop_reason;
          break;
        case "error":
          streamError = ev.error?.message || "AI 服务出错";
          break;
      }
    };

    const parse = (final: boolean) => {
      const text = xhr.responseText || "";
      if (text.length <= seen && !final) return;
      pending += text.slice(seen);
      seen = text.length;
      const parts = pending.split(/\r?\n\r?\n/);
      pending = final ? "" : parts.pop() || "";
      for (const part of parts) {
        const data = part
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trim())
          .join("");
        if (!data || data === "[DONE]") continue;
        try {
          handle(JSON.parse(data));
        } catch {
          /* ignore malformed line */
        }
      }
    };

    xhr.onprogress = () => {
      if (xhr.status === 200) parse(false);
    };
    xhr.onload = () => {
      if (xhr.status !== 200) return reject(new AIError(friendly(xhr.status, xhr.responseText || ""), xhr.status));
      parse(true);
      if (streamError) return reject(new AIError(streamError, 500));
      resolve({ content: blocks.filter(Boolean), stop_reason: stop });
    };
    xhr.onerror = () => reject(new AIError(friendly(0, ""), 0));
    xhr.ontimeout = () => reject(new AIError("AI 响应超时，请重试。", 0));
    if (opts.signal) {
      opts.signal.onabort = () => {
        xhr.abort();
        reject(new AIError("已取消", -1));
      };
    }
    xhr.send(JSON.stringify(body));
  });
}

async function callFetch(opts: CallOptions): Promise<Message> {
  const p = providerOf(opts.key);
  const base = baseOverride || (globalThis as any).__TRIPMATE_AI_BASE__;
  const url = base ? String(base).replace(/\/$/, "") + "/v1/messages" : ENDPOINT[p];
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": opts.key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: MODEL[p], ...opts.body, stream: false }),
    });
  } catch {
    throw new AIError(friendly(0, ""), 0);
  }
  const text = await res.text();
  if (res.status !== 200) throw new AIError(friendly(res.status, text), res.status);
  let m: any;
  try {
    m = JSON.parse(text);
  } catch {
    throw new AIError("AI 返回的内容格式不对", 500);
  }
  const content: Block[] = m.content || [];
  for (const b of content) {
    if (b.type === "text") opts.onText?.((b.text || "").length);
    if (b.type === "server_tool_use") opts.onToolUse?.(b);
  }
  return { content, stop_reason: m.stop_reason ?? null };
}

/** Pull a JSON object out of model text (DeepSeek may wrap it in ``` fences or add a sentence). */
export function parseJSON<T>(text: string): T {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{"),
      b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new AIError("AI 返回的内容格式不对，请再试一次。");
  }
}

export interface Signal {
  aborted: boolean;
  onabort?: () => void;
}
export const makeSignal = (): Signal & { abort: () => void } => {
  const s: any = { aborted: false };
  s.abort = () => {
    s.aborted = true;
    s.onabort?.();
  };
  return s;
};

/** One structured (JSON) answer. Claude gets the schema natively; DeepSeek gets it in the prompt. */
export async function structured<T>(o: {
  key: string;
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  schema: object;
  maxTokens?: number;
  onText?: (chars: number) => void;
  signal?: Signal;
}): Promise<T> {
  const ds = providerOf(o.key) === "deepseek";
  const body: Record<string, any> = ds
    ? {
        max_tokens: o.maxTokens ?? 8000,
        system:
          o.system +
          "\n\n【输出格式】只输出一个 JSON 对象，不要任何解释文字，不要 Markdown 代码块。JSON 必须严格符合下面的 JSON Schema（所有字段都必须出现，不能多出字段）：\n" +
          JSON.stringify(o.schema),
        messages: o.messages,
        thinking: { type: "disabled" },
      }
    : {
        max_tokens: o.maxTokens ?? 8000,
        system: o.system,
        messages: o.messages,
        output_config: { effort: "medium", format: { type: "json_schema", schema: o.schema } },
      };
  const msg = await callMessages({ key: o.key, body, onText: o.onText, signal: o.signal });
  if (msg.stop_reason === "max_tokens") throw new AIError("回复太长被截断了，请减少数量后再试。");
  const text = msg.content.map((b) => (b.type === "text" ? b.text || "" : "")).join("");
  return ds ? parseJSON<T>(text) : (JSON.parse(text) as T);
}

/** Research with live web search; returns notes plus the cited sources. */
export async function research(o: {
  key: string;
  system: string;
  prompt: string;
  maxSearches?: number;
  onSearch?: (q: string) => void;
  onText?: (chars: number) => void;
  signal?: Signal;
}): Promise<{ notes: string; sources: { title: string; url: string }[] }> {
  const ds = providerOf(o.key) === "deepseek";
  const sources: { title: string; url: string }[] = [];
  let messages: any[] = [{ role: "user", content: o.prompt }];
  let notes = "";
  for (let turn = 0; turn < 4; turn++) {
    const body: Record<string, any> = ds
      ? {
          max_tokens: 16000,
          system: o.system + `\n\n联网搜索大约 ${o.maxSearches ?? 8} 次即可。`,
          messages,
          thinking: { type: "disabled" },
          tools: [{ type: "deepseek_web_search", name: "deepseek_web_search" }],
        }
      : {
          max_tokens: 16000,
          system: o.system,
          messages,
          output_config: { effort: "medium" },
          tools: [{ type: "web_search_20250305", name: "web_search", max_uses: o.maxSearches ?? 8 }],
        };
    const msg = await callMessages({
      key: o.key,
      body,
      onText: o.onText,
      signal: o.signal,
      onToolUse: (b) => {
        const q = b.input?.query ?? (Array.isArray(b.input?.queries) ? b.input.queries.join(" / ") : undefined);
        if (q) o.onSearch?.(String(q));
      },
    });
    for (const b of msg.content) {
      if (b.type !== "text") continue;
      notes += b.text || "";
      for (const c of b.citations || []) if (c.url && !sources.some((s) => s.url === c.url)) sources.push({ title: c.title || c.url, url: c.url });
    }
    if (msg.stop_reason !== "pause_turn") break;
    messages = [...messages, { role: "assistant", content: msg.content }];
  }
  return { notes, sources: sources.slice(0, 30) };
}
