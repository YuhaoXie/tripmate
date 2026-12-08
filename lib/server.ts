import Anthropic from "@anthropic-ai/sdk";

export const MODEL = process.env.CLAUDE_MODEL || "claude-sonnet-5-5";
export const hasSiteKey = () => !!process.env.ANTHROPIC_API_KEY;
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
    if (!/^sk-ant-[A-Za-z0-9_\-]{10,}$/.test(userKey)) return Response.json({ error: "bad_key", message: "API 密钥格式不对，应以 sk-ant- 开头。" }, { status: 400 });
    return { mode: "user", key: userKey };
  }
  if (hasSiteKey()) {
    const code = process.env.ACCESS_CODE;
    if (code && req.headers.get("x-access-code") !== code)
      return Response.json({ error: "access", message: "使用网站额度需要访问口令，或者改用你自己的 API 密钥。" }, { status: 401 });
    return { mode: "site", key: process.env.ANTHROPIC_API_KEY as string };
  }
  return { mode: "demo", key: "" };
}

export function claude(apiKey: string) {
  return new Anthropic({ apiKey, maxRetries: 2 });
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
  const stream = claude(opts.apiKey).messages.stream({
    model: MODEL,
    max_tokens: opts.maxTokens ?? 8000,
    system: opts.system,
    messages: opts.messages,
    output_config: { effort: opts.effort ?? "medium", format: { type: "json_schema", schema: opts.schema } },
  });
  let chars = 0;
  stream.on("text", (t) => {
    chars += t.length;
    opts.onProgress?.(chars);
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("Claude 拒绝了这个请求");
  if (msg.stop_reason === "max_tokens") throw new Error("回复太长被截断了，请减少数量后再试");
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return JSON.parse(text) as T;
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
    const stream = claude(opts.apiKey).messages.stream({
      model: MODEL,
      max_tokens: 16000,
      system: opts.system,
      messages,
      output_config: { effort: "medium" },
      tools: [{ type: "web_search_20250305", name: "web_search", max_uses: opts.maxSearches ?? 6 }],
    });
    stream.on("contentBlock", (block: any) => {
      if (block.type === "server_tool_use" && block.name === "web_search" && block.input?.query) opts.onSearch?.(String(block.input.query));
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
  if (s === 401) return "Claude API 密钥无效或已失效，请检查密钥。";
  if (s === 429) return "请求太频繁或额度不足，请稍后再试。";
  if (s === 529 || s === 503) return "Claude 服务繁忙，请稍后再试。";
  if (s === 400) return "请求参数有误：" + (e?.error?.error?.message || e?.message || "");
  return e?.message || "出错了，请再试一次。";
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
