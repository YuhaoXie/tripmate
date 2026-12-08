"use client";
import { useRef, useState } from "react";
import { postJSON, postSSE, uid, ymd, type Settings } from "@/lib/client";
import type { Brief, Category, ChatMessage, ChatTurnResult, Destination, Item, Question } from "@/lib/types";

const EXAMPLES = ["帮我查查京都有什么好玩的", "下个月想去冰岛自驾一周", "周末在纽约，想吃好吃的看展", "带爸妈去成都玩 4 天"];

export default function NewTrip(props: { settings: Settings; ready: boolean; onCreated: (d: Destination) => void; onNeedSettings: () => void }) {
  const [msgs, setMsgs] = useState<(ChatMessage & { questions?: Question[] })[]>([]);
  const [text, setText] = useState("");
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const [brief, setBrief] = useState<Brief | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [gen, setGen] = useState<{ status: string; searches: string[]; chars: number } | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const last = msgs[msgs.length - 1];
  const openQs = last?.role === "assistant" ? last.questions || [] : [];

  async function send(userText: string) {
    if (!props.ready) return props.onNeedSettings();
    const t = userText.trim();
    if (!t || busy) return;
    const next = [...msgs, { role: "user" as const, content: t }];
    setMsgs(next);
    setText("");
    setPicks({});
    setErr("");
    setBusy(true);
    try {
      const r = await postJSON<ChatTurnResult>("/api/chat", { messages: next.map(({ role, content }) => ({ role, content })) }, props.settings);
      const qText = r.questions.length ? "\n" + r.questions.map((q, i) => `${i + 1}. ${q.question}（选项：${q.options.join(" / ")}）`).join("\n") : "";
      setMsgs([...next, { role: "assistant", content: r.reply + qText, questions: r.questions }]);
      setBrief(r.brief);
      if (r.ready) await generate(r.brief, [...next, { role: "assistant", content: r.reply }]);
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }

  function answer() {
    const lines = openQs.map((q) => (picks[q.id]?.length ? `${q.question}：${picks[q.id].join("、")}` : "")).filter(Boolean);
    if (text.trim()) lines.push(text.trim());
    if (lines.length) send(lines.join("\n"));
  }

  async function generate(b: Brief, chat: ChatMessage[]) {
    if (!props.ready) return props.onNeedSettings();
    setGen({ status: "开始准备…", searches: [], chars: 0 });
    setErr("");
    ctl.current = new AbortController();
    try {
      const done = await postSSE<{ intro: string; categories: Category[]; items: Item[]; sources: { title: string; url: string }[]; notes?: string }>(
        "/api/recommend",
        { brief: b, count: 50 },
        props.settings,
        (e) =>
          setGen((g) =>
            !g ? g : e.type === "search" ? { ...g, searches: [...g.searches, e.query] } : e.type === "progress" ? { ...g, chars: e.chars } : e.type === "status" ? { ...g, status: e.text } : g,
          ),
        ctl.current.signal,
      );
      const today = new Date();
      const s = b.startDate || ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7));
      const end = b.endDate || ymd(new Date(+new Date(s + "T12:00:00") + 2 * 864e5));
      const d: Destination = {
        id: uid(),
        title: b.destination || "新目的地",
        brief: b,
        intro: done.intro,
        categories: done.categories,
        items: done.items,
        sources: done.sources || [],
        filterNote: done.notes || "",
        chat,
        selection: { ids: [], start: s, end, pace: /轻松/.test(b.pace) ? "easy" : /紧/.test(b.pace) ? "fast" : "mid", mode: /自驾|开车|租车/.test(b.transport) ? "drive" : "transit", extra: "", base: null, optimize: false },
        plan: null,
        routes: {},
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      props.onCreated(d);
    } catch (e: any) {
      if (e.name !== "AbortError") setErr(e.message);
    } finally {
      setGen(null);
    }
  }

  return (
    <div style={{ maxWidth: 760, margin: "0 auto", padding: "clamp(20px,5vw,56px) 18px 40px", display: "flex", flexDirection: "column", gap: 18 }}>
      {!msgs.length && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h1 className="brand" style={{ fontSize: "clamp(32px,5vw,48px)" }}>想去哪里玩？</h1>
          <p className="mute" style={{ margin: 0 }}>说一个地方，AI 会先问你几个问题，然后联网查找最新的推荐，标在地图上；你挑好想去的地方和日期，它再帮你排出顺路的日程和路线。</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {EXAMPLES.map((x) => (
              <button key={x} className="chip" onClick={() => send(x)} disabled={busy}>{x}</button>
            ))}
          </div>
        </div>
      )}

      {msgs.map((m, i) => (
        <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%" }}>
          <div className="card" style={{ padding: "10px 14px", whiteSpace: "pre-wrap", background: m.role === "user" ? "var(--ink)" : "var(--panel)", color: m.role === "user" ? "var(--bg)" : "var(--ink)", borderColor: m.role === "user" ? "var(--ink)" : "var(--line)" }}>
            {m.role === "assistant" ? m.content.split("\n1. ")[0] : m.content}
          </div>
        </div>
      ))}

      {openQs.length > 0 && !gen && (
        <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 14 }}>
          {openQs.map((q) => (
            <div key={q.id} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <b style={{ fontWeight: 500 }}>{q.question}{q.allowMultiple && <span className="mute small">（可多选）</span>}</b>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {q.options.map((o) => {
                  const on = picks[q.id]?.includes(o);
                  return (
                    <button
                      key={o}
                      className="chip"
                      aria-pressed={!!on}
                      onClick={() =>
                        setPicks((p) => {
                          const cur = p[q.id] || [];
                          return { ...p, [q.id]: on ? cur.filter((x) => x !== o) : q.allowMultiple ? [...cur, o] : [o] };
                        })
                      }
                    >
                      {o}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn pri" onClick={answer} disabled={busy}>发送回答</button>
            {brief && <button className="btn" onClick={() => generate(brief, msgs)} disabled={busy}>跳过，直接推荐</button>}
          </div>
        </div>
      )}

      {busy && !gen && <p className="mute"><span className="spin" /> 正在思考…</p>}

      {gen && (
        <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 8 }}>
          <b><span className="spin" /> {gen.status}</b>
          <p className="small mute" style={{ margin: 0 }}>联网搜索和整理约 50 个推荐通常需要 2–4 分钟，请不要关闭页面。</p>
          {gen.searches.length > 0 && (
            <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
              {gen.searches.map((q, i) => <li key={i}>搜索：{q}</li>)}
            </ul>
          )}
          {gen.chars > 0 && <span className="small mute">已写出 {gen.chars} 字</span>}
          <button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => ctl.current?.abort()}>取消</button>
        </div>
      )}

      {err && <p className="card" style={{ padding: 12, borderColor: "var(--bad)", margin: 0 }}>{err}</p>}

      {!gen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            openQs.length ? answer() : send(text);
          }}
          style={{ display: "flex", gap: 8, position: "sticky", bottom: 12 }}
        >
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder={openQs.length ? "也可以直接打字补充…" : "比如：帮我查查里斯本有什么好玩的"} aria-label="输入" />
          <button className="btn acc" disabled={busy || (!text.trim() && !openQs.length)}>发送</button>
        </form>
      )}
    </div>
  );
}
