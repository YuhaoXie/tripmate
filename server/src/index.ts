// TripMate server. The phone hands over a long AI task (POST /tasks) and can then leave the app: the task runs here as a
// Cloudflare Workflow, which keeps going on its own and retries failed steps. When it is done the phone gets a push
// notification and fetches the result (GET /tasks/:id).
//
// The planning code is the app's own (mobile/src/lib/jobs.ts). Every outside request it makes (AI, maps, flights) runs
// as a durable Workflow step: if the Worker is restarted, finished steps are not repeated.
import { AsyncLocalStorage } from "node:async_hooks";
import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import { noticeFor, runJobInput, type JobInput } from "../../mobile/src/lib/jobs";
import { sendPush } from "./fcm";

interface Env {
  TASKS: Workflow<Params>;
  SERVER_TOKEN?: string;
  FCM_SERVICE_ACCOUNT?: string;
  /** Tests only: send AI requests to a local fake server. */
  AI_BASE?: string;
}

interface Params {
  input: JobInput;
  aiKey: string;
  label?: string;
  pushToken?: string | null;
  /** Phone's Date.getTimezoneOffset() (minutes). */
  tzOffset?: number;
}

// ---------------------------------------------------------------- per-task context
interface Ctx {
  step: WorkflowStep;
  seen: Record<string, number>;
  /** Milliseconds to add to UTC so that the planning code sees the phone's local clock. */
  shift: number;
}
const als = new AsyncLocalStorage<Ctx>();

// The planning code reads the local time with `new Date()` / getHours(). Workers run in UTC, so inside a task the
// clock is shifted to the phone's time zone.
const RealDate = Date;
const shift = () => als.getStore()?.shift ?? 0;
class PhoneDate extends RealDate {
  constructor(...a: any[]) {
    if (a.length === 0) super(RealDate.now() + shift());
    else super(...(a as [any]));
  }
  static now() {
    return RealDate.now() + shift();
  }
}
(globalThis as any).Date = PhoneDate;

// Every request made by the planning code becomes a Workflow step (cached result, automatic retries).
const realFetch: typeof fetch = globalThis.fetch.bind(globalThis);
async function hash(s: string) {
  const d = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
const NO_BODY = new Set([101, 204, 205, 304]);
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const ctx = als.getStore();
  if (!ctx) return realFetch(input as any, init);
  const req = new Request(input as any, init);
  const body = init?.body == null ? "" : typeof init.body === "string" ? init.body : await req.clone().text();
  const h = await hash(`${req.method} ${req.url} ${body}`);
  const n = (ctx.seen[h] = (ctx.seen[h] || 0) + 1);
  const host = new URL(req.url).hostname.replace(/^(www|restapi|api|places|routes)\./, "");
  const r = await ctx.step.do(
    `${host} ${h}#${n}`,
    { retries: { limit: 3, delay: "5 seconds", backoff: "exponential" }, timeout: "10 minutes" },
    async () => {
      const res = await realFetch(req.url, { method: req.method, headers: req.headers, body: body || undefined });
      const text = await res.text();
      // Busy / rate limited: let the Workflow retry this step later.
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      return { status: res.status, text, type: res.headers.get("content-type") || "" };
    },
  );
  return new Response(NO_BODY.has(r.status) ? null : r.text, { status: r.status, headers: { "content-type": r.type } });
}) as typeof fetch;

// ---------------------------------------------------------------- the task
export class TripTask extends WorkflowEntrypoint<Env, Params> {
  async run(event: Readonly<WorkflowEvent<Params>>, step: WorkflowStep) {
    const { input, aiKey, pushToken, tzOffset = 0, label = "TripMate" } = event.payload;
    if (this.env.AI_BASE) (globalThis as any).__TRIPMATE_AI_BASE__ = this.env.AI_BASE;
    const ctx: Ctx = { step, seen: {}, shift: -tzOffset * 60000 };
    let result: any;
    let error = "";
    try {
      result = await als.run(ctx, () => runJobInput(aiKey, input, {}));
      // The result must be plain JSON to be stored.
      result = JSON.parse(JSON.stringify(result));
    } catch (e: any) {
      error = e?.message || String(e);
    }
    const n = error ? { title: `${label}失败`, body: error.slice(0, 150), url: `/trip/${input.destId}` } : noticeFor(input, result);
    if (error && (input.kind === "recommend" || input.kind === "now")) n.url = input.kind === "now" ? "/now" : "/new";
    await step.do("notify phone", async () => {
      try {
        return await sendPush(this.env.FCM_SERVICE_ACCOUNT, pushToken, { title: n.title, body: n.body, data: { taskId: event.instanceId, url: n.url } }, realFetch);
      } catch (e: any) {
        return "push error: " + (e?.message || e);
      }
    });
    if (error) throw new Error(error);
    return result;
  }
}

// ---------------------------------------------------------------- HTTP API for the app
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type, x-tripmate-token", "access-control-allow-methods": "GET, POST" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json", ...CORS } });
const KINDS = new Set(["recommend", "more", "plan", "travel", "now"]);

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (url.pathname === "/" || url.pathname === "/health") return json({ ok: true, service: "tripmate-server" });
    if (env.SERVER_TOKEN && req.headers.get("x-tripmate-token") !== env.SERVER_TOKEN) return json({ error: "未授权" }, 401);

    if (req.method === "POST" && url.pathname === "/tasks") {
      const p = (await req.json().catch(() => null)) as (Params & { label?: string }) | null;
      if (!p?.input || !KINDS.has(p.input.kind) || !p.input.destId) return json({ error: "任务格式不对" }, 400);
      if (!p.aiKey) return json({ error: "缺少 AI 密钥" }, 400);
      const inst = await env.TASKS.create({
        params: { input: p.input, aiKey: p.aiKey, label: p.label, pushToken: p.pushToken || null, tzOffset: Number(p.tzOffset) || 0 },
        // Tasks carry the user's AI key: keep them only as long as the phone needs to fetch the result.
        retention: { successRetention: "1 day", errorRetention: "1 day" },
      });
      return json({ id: inst.id });
    }

    const m = url.pathname.match(/^\/tasks\/([\w-]+)(\/cancel)?$/);
    if (m) {
      let inst;
      try {
        inst = await env.TASKS.get(m[1]);
      } catch {
        return json({ status: "unknown", error: "任务不存在或已过期" });
      }
      if (m[2] && req.method === "POST") {
        await inst.terminate().catch(() => {});
        return json({ ok: true });
      }
      const st = await inst.status();
      return json({ status: st.status, output: st.status === "complete" ? st.output : undefined, error: st.error?.message });
    }
    return json({ error: "not found" }, 404);
  },
};
