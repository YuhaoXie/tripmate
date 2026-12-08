import Anthropic from "@anthropic-ai/sdk";

/**
 * Two AI providers are supported. Which one a request uses is decided by the key itself:
 * keys starting with "sk-ant-" go to Claude (Anthropic); other "sk-" keys go to DeepSeek,
 * through DeepSeek's Anthropic-compatible endpoint, so the same SDK and code path serve both.
 */
export type Provider = "anthropic" | "deepseek";
export const providerOf = (key: string): Provider => (key.startsWith("sk-ant-") ? "anthropic" : "deepseek");
const CLAUDE_MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
const DEEPSEEK_MODEL = process.env.DEEPSEEK_MODEL || "deepseek-flash";
export const modelFor = (key: string) => (providerOf(key) === "anthropic" ? CLAUDE_MODEL : DEEPSEEK_MODEL);
const siteKey = () => process.env.ANTHROPIC_API_KEY || process.env.DEEPSEEK_API_KEY || "";
export const hasSiteKey = () => !!siteKey();
export const siteProvider = (): Provider | null => (siteKey() ? providerOf(siteKey()) : null);
export const MODEL = siteKey() ? modelFor(siteKey()) : CLAUDE_MODEL;
export const providerName = (key: string) => (providerOf(key) === "anthropic" ? "Claude" : "DeepSeek");
export const hasGoogle = () => !!process.env.GOOGLE_SERVER_API_KEY;
export const allowUserKeys = () => process.env.ALLOW_USER_KEYS !== "false";

export type KeyMode = "site" | "user" | "demo";

/**
 * Decide which Claude credential a request uses.
 * - "user": the visitor sent their own API key (header x-user-api-key). It is used for this request only, never stored or logged.
 * - "site": the site's own ANTHROPIC_API_KEY (protected by ACCESS_CODE when set).
 * - "demo": no key anywhere -> canned demo data so the UI can be tried.
 */
export function resolveKey(req: Request): { mode: KeyMode; key: string } | Response {
  const userKey = (req.headers.get("x-user-api-key") || "").trim();
  if (userKey) {
    if (!allowUserKeys()) return Response.json({ error: "user_keys_disabled", message: "这个网站没有开放“使用自己的 API 密钥”。" }, { status: 403 });
    if (!/^sk-[A-Za-z0-9_\-]{16,}$/.test(userKey)) return Response.json({ error: "bad_key", message: "API 密钥格式不对：Claude 密钥以 sk-ant- 开头，DeepSeek 密钥以 sk- 开头。" }, { status: 400 });
    return { mode: "user", key: userKey };
  }
  if (hasSiteKey()) {
    const code = process.env.ACCESS_CODE;
    if (code && req.headers.get("x-access-code") !== code)
      return Response.json({ error: "access", message: "使用网站额度需要访问口令，或者改用你自己的 API 密钥。" }, { status: 401 });
    return { mode: "site", key: siteKey() };
  }
  return { mode: "demo", key: "" };
}

export function claude(apiKey: string) {
  return providerOf(apiKey) === "anthropic"
    ? new Anthropic({ apiKey, maxRetries: 2 })
    : new Anthropic({ apiKey, baseURL: process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com/anthropic", maxRetries: 2 });
}

/** Pull a JSON object out of model text (DeepSeek may wrap it in ``` fences or add a sentence around it). */
function parseJSON(text: string) {
  const t = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
    throw new Error("AI 返回的内容不是有效的 JSON，请再试一次。");
  }
}

/** Ask Claude for JSON that matches `schema`. Streams internally so long answers don't time out. */
export async function structured<T>(opts: {
  apiKey: string;
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  schema: Record<string, unknown>;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
  onProgress?: (chars: number) => void;
}): Promise<T> {
  const ds = providerOf(opts.apiKey) === "deepseek";
  // DeepSeek's Anthropic endpoint supports only output_config.effort, not JSON schemas,
  // so for DeepSeek the schema goes into the system prompt and the reply is parsed leniently.
  const params: any = ds
    ? {
        model: modelFor(opts.apiKey),
        max_tokens: opts.maxTokens ?? 8000,
        system:
          opts.system +
          "\n\n【输出格式】只输出一个 JSON 对象，不要任何解释文字，不要 Markdown 代码块。JSON 必须严格符合下面的 JSON Schema（所有字段都必须出现，不能多出字段）：\n" +
          JSON.stringify(opts.schema),
        messages: opts.messages,
        thinking: { type: "disabled" },
      }
    : {
        model: modelFor(opts.apiKey),
        max_tokens: opts.maxTokens ?? 8000,
        system: opts.system,
        messages: opts.messages,
        output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema: opts.schema } },
      };
  const stream = claude(opts.apiKey).messages.stream(params);
  let chars = 0;
  stream.on("text", (t) => {
    chars += t.length;
    opts.onProgress?.(chars);
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("AI 拒绝了这个请求");
  if (msg.stop_reason === "max_tokens") throw new Error("回复太长被截断了，请减少数量后再试");
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return (ds ? parseJSON(text) : JSON.parse(text)) as T;
}

/** Research with web search; returns plain-text notes plus the sources Claude cited. */
export async function research(opts: {
  apiKey: string;
  system: string;
  prompt: string;
  maxSearches?: number;
  onSearch?: (query: string) => void;
}): Promise<{ notes: string; sources: { title: string; url: string }[] }> {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: opts.prompt }];
  const sources = new Map<string, string>();
  let notes = "";
  for (let round = 0; round < 4; round++) {
    const ds = providerOf(opts.apiKey) === "deepseek";
    const params: any = ds
      ? {
          // DeepSeek's own search tool; it has no max_uses option, so the prompt asks for restraint instead.
          model: modelFor(opts.apiKey),
          max_tokens: 16000,
          system: opts.system + `\n\n联网搜索最多 ${opts.maxSearches ?? 6} 次左右即可。`,
          messages,
          thinking: { type: "disabled" },
          tools: [{ type: "deepseek_web_search", name: "deepseek_web_search" }],
        }
      : {
          model: modelFor(opts.apiKey),
          max_tokens: 16000,
          system: opts.system,
          messages,
          output_config: { effort: "medium" },
          tools: [{ type: "web_search_20250305", name: "web_search", max_uses: opts.maxSearches ?? 6 }],
        };
    const stream = claude(opts.apiKey).messages.stream(params);
    stream.on("contentBlock", (block: any) => {
      if (block.type !== "server_tool_use") return;
      const q = block.input?.query ?? (Array.isArray(block.input?.queries) ? block.input.queries.join(" / ") : undefined);
      if (q) opts.onSearch?.(String(q));
    });
    const msg = await stream.finalMessage();
    for (const b of msg.content as any[]) {
      if (b.type === "text") {
        notes += b.text;
        for (const c of b.citations || []) if (c.url) sources.set(c.url, c.title || c.url);
      }
    }
    if (msg.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: msg.content as any });
      continue;
    }
    break;
  }
  return { notes, sources: [...sources].slice(0, 20).map(([url, title]) => ({ url, title })) };
}

/** Server-Sent Events helper for long jobs. */
export function sse(run: (send: (data: unknown) => void) => Promise<void>) {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(ctrl) {
      const send = (data: unknown) => ctrl.enqueue(enc.encode(`data: ${JSON.stringify(data)}\n\n`));
      const ping = setInterval(() => ctrl.enqueue(enc.encode(`: ping\n\n`)), 15000);
      try {
        await run(send);
      } catch (e: any) {
        send({ type: "error", message: friendlyError(e) });
      } finally {
        clearInterval(ping);
        ctrl.close();
      }
    },
  });
  return new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive" },
  });
}

export function friendlyError(e: any): string {
  const s = e?.status;
  if (s === 401) return "API 密钥无效或已失效，请检查密钥。";
  if (s === 402) return "API 账户余额不足，请先充值。";
  if (s === 429) return "请求太频繁或额度不足，请稍后再试。";
  if (s === 529 || s === 503 || s === 500) return "AI 服务繁忙，请稍后再试。";
  if (s === 400) return "请求参数有误：" + (e?.error?.error?.message || e?.message || "");
  return e?.message || "出错了，请再试一次。";
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
