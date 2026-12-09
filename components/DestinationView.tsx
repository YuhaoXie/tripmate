"use client";
import dynamic from "next/dynamic";
import { Fragment, useMemo, useRef, useState } from "react";
import { dateRange, dur, hm, md, postSSE, type Settings } from "@/lib/client";
import { modeLabel } from "@/lib/geo";
import { isEnded, links, priceLabel, ratingLabel } from "@/lib/display";
import { openPage } from "@/lib/native";
import { buildTimeline, dayPoints, CAPS, type TLDay } from "@/lib/timeline";
import type { Category, DayRoute, Destination, Item, Plan } from "@/lib/types";
import type { MapRoute } from "./MapView";

const MapView = dynamic(() => import("./MapView"), { ssr: false, loading: () => <div className="card" style={{ height: "100%", display: "grid", placeItems: "center" }}><span className="spin" /></div> });
const DAYC = ["#1f6feb", "#e8552d", "#0f8a7e", "#8250df", "#bf3989", "#9a6700", "#2f6b3a", "#d1242f"];
const TOD: Record<string, string> = { morning: "上午", daytime: "白天", evening: "晚上", lunch: "午餐", dinner: "晚餐", anytime: "随时" };
const WDN = "日一二三四五六";
const tone = { ok: "var(--ok)", warn: "var(--warn)", bad: "var(--bad)" };
const VERDICT_TONE: Record<string, string> = { 很轻松: "var(--ok)", 刚刚好: "var(--ok)", 有点赶: "var(--warn)", 太满了: "var(--bad)" };

export default function DestinationView(props: {
  dest: Destination;
  settings: Settings;
  ready: boolean;
  onChange: (d: Destination) => void;
  onDelete: () => void;
  onNeedSettings: () => void;
}) {
  const d = props.dest;
  const sel = d.selection;
  const [cat, setCat] = useState<string>("all");
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState<string | null>(null);
  const [tab, setTab] = useState<"list" | "map" | "plan">("list");
  const [dayView, setDayView] = useState<string>("all");
  const [busy, setBusy] = useState<string>("");
  const [err, setErr] = useState("");
  const [more, setMore] = useState("");
  const [showEnded, setShowEnded] = useState(false);
  const [baseQ, setBaseQ] = useState(sel.base?.name || "");
  const ctl = useRef<AbortController | null>(null);

  const byId = useMemo(() => Object.fromEntries(d.items.map((x) => [x.id, x])), [d.items]);
  const catById = useMemo(() => Object.fromEntries(d.categories.map((c) => [c.id, c])), [d.categories]);
  const set = (patch: Partial<Destination>) => props.onChange({ ...d, ...patch, updatedAt: Date.now() });
  const setSel = (patch: Partial<Destination["selection"]>) => set({ selection: { ...sel, ...patch } });
  const toggle = (id: string) => setSel({ ids: sel.ids.includes(id) ? sel.ids.filter((x) => x !== id) : [...sel.ids, id] });

  const endedN = d.items.filter((x) => isEnded(x)).length;
  const shown = d.items.filter(
    (x) =>
      (showEnded || !isEnded(x) || sel.ids.includes(x.id)) &&
      (cat === "all" || (cat === "sel" ? sel.ids.includes(x.id) : x.category === cat)) &&
      (!q || (x.name + x.localName + x.why + x.area + x.details.what).toLowerCase().includes(q.toLowerCase())),
  );
  const dates = dateRange(sel.start, sel.end);

  const timeline: TLDay[] = useMemo(
    () => (d.plan ? buildTimeline(d.plan, byId, d.routes || {}, sel.base, sel.pace, sel.mode) : []),
    [d.plan, byId, d.routes, sel.base, sel.pace, sel.mode],
  );
  const mapRoutes: MapRoute[] = timeline
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.stops.length && (dayView === "all" || dayView === t.date))
    .map(({ t, i }) => ({ date: t.date, color: DAYC[i % DAYC.length], polylines: d.routes?.[t.date]?.polylines || [], order: t.stops.map((s) => s.item.id) }));

  async function loadRoutes(plan: Plan, dd: Destination) {
    const pts = dayPoints(plan, Object.fromEntries(dd.items.map((x) => [x.id, x])), dd.selection.base).filter((p) => p.points.length > 1);
    if (!pts.length) return {};
    setBusy("正在计算真实路线…");
    const r = await fetch("/api/routes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days: pts.map((p) => ({ date: p.date, points: p.points })), mode: dd.selection.mode, optimize: dd.selection.optimize }),
    });
    const j = await r.json();
    return Object.fromEntries((j.routes as DayRoute[]).map((x) => [x.date, x]));
  }

  async function plan() {
    if (!props.ready) return props.onNeedSettings();
    if (!sel.ids.length || !dates.length) return;
    setErr("");
    setBusy("AI 正在规划…");
    ctl.current = new AbortController();
    try {
      const items = sel.ids.map((id) => byId[id]).filter(Boolean);
      const done = await postSSE<{ plan: Plan }>(
        "/api/plan",
        { brief: d.brief, items, dates, pace: sel.pace, mode: sel.mode, base: sel.base, extra: sel.extra },
        props.settings,
        (e) => e.type === "progress" ? setBusy(`AI 正在规划…已写出 ${e.chars} 字`) : e.type === "status" && setBusy(e.text),
        ctl.current.signal,
      );
      const p = done.plan;
      p.days = p.days.filter((x) => dates.includes(x.date)).sort((a, b) => a.date.localeCompare(b.date));
      const routes = await loadRoutes(p, d).catch(() => ({}));
      props.onChange({ ...d, plan: p, routes, updatedAt: Date.now() });
      setDayView("all");
      setTab("plan");
    } catch (e: any) {
      if (e.name !== "AbortError") setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  async function reroute() {
    if (!d.plan) return;
    try {
      const routes = await loadRoutes(d.plan, d);
      set({ routes });
    } catch (e: any) {
      setErr("路线计算失败：" + e.message);
    } finally {
      setBusy("");
    }
  }

  async function addMore() {
    if (!props.ready) return props.onNeedSettings();
    setErr("");
    setBusy("正在补充推荐…");
    try {
      const done = await postSSE<{ categories: Category[]; items: Item[] }>(
        "/api/recommend",
        { brief: d.brief, exclude: d.items.map((x) => x.name), focus: more, count: 12 },
        props.settings,
        (e) => e.type === "status" ? setBusy(e.text) : e.type === "search" && setBusy("搜索：" + e.query),
      );
      const cats = [...d.categories];
      const remap: Record<string, string> = {};
      done.categories.forEach((c) => {
        const same = cats.find((x) => x.name === c.name || x.id === c.id);
        if (same) remap[c.id] = same.id;
        else {
          const nc = { ...c, id: cats.some((x) => x.id === c.id) ? c.id + "2" : c.id, color: DAYC[cats.length % DAYC.length] };
          remap[c.id] = nc.id;
          cats.push(nc);
        }
      });
      const names = new Set(d.items.map((x) => x.name));
      const add = done.items.filter((x) => !names.has(x.name)).map((x) => ({ ...x, category: remap[x.category] || x.category }));
      set({ categories: cats, items: [...d.items, ...add] });
      setMore("");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  async function findBase() {
    const t = baseQ.trim();
    if (!t) return setSel({ base: null });
    setBusy("正在查找住处…");
    try {
      const r = await fetch(`/api/places?q=${encodeURIComponent(t + " " + d.brief.destination)}&lat=${d.brief.centerLat}&lng=${d.brief.centerLng}`);
      const j = await r.json();
      if (j.hit) setSel({ base: { name: t, lat: j.hit.lat, lng: j.hit.lng, address: j.hit.address } });
      else setErr(j.configured ? "没找到这个地方，换个写法试试（比如酒店全名）。" : "服务器没有配置 Google 密钥，无法搜索住处；可以直接从推荐里选一个地点当作住处附近。");
    } finally {
      setBusy("");
    }
  }

  function gmapsDay(t: TLDay) {
    const pts = (t.startPoint ? [t.startPoint] : []).concat(t.stops.map((s) => ({ lat: s.item.lat, lng: s.item.lng, name: s.item.name })));
    if (t.legBack && sel.base) pts.push({ ...sel.base });
    if (pts.length < 2) return `https://www.google.com/maps/search/?api=1&query=${pts[0].lat},${pts[0].lng}`;
    const f = (p: { lat: number; lng: number }) => `${p.lat},${p.lng}`;
    return `https://www.google.com/maps/dir/?api=1&origin=${f(pts[0])}&destination=${f(pts[pts.length - 1])}&waypoints=${encodeURIComponent(pts.slice(1, -1).slice(0, 9).map(f).join("|"))}&travelmode=${sel.mode === "drive" ? "driving" : "transit"}`;
  }
  const openPdf = (kind: "recs" | "plan") => openPage(`/print?id=${encodeURIComponent(d.id)}&kind=${kind}`);

  async function copyText() {
    const txt = timeline
      .filter((t) => t.stops.length)
      .map((t) => `${md(t.date)}${t.title ? " · " + t.title : ""}\n` + t.stops.map((s) => `  ${hm(s.start)}-${hm(s.end)} ${s.item.name}${s.note ? "（" + s.note + "）" : ""}`).join("\n"))
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(`${d.title} 行程\n\n${txt}`);
      setBusy("");
      setErr("");
      alert("已复制");
    } catch {
      setErr("复制失败，请手动选择文字复制。");
    }
  }

  const totalCost = sel.ids.reduce((s, id) => s + (byId[id]?.costPerPerson || 0), 0);
  const booking = sel.ids.map((id) => byId[id]).filter((x) => x && x.booking);

  return (
    <div className="dv">
      <style>{`
        .dv{padding:18px clamp(14px,2.5vw,28px) 40px;display:flex;flex-direction:column;gap:16px}
        .dvh{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:flex-end;justify-content:space-between}
        .dvh h1{font-size:clamp(28px,4vw,40px)}
        .dvg{display:grid;grid-template-columns:minmax(320px,420px) minmax(0,1fr);gap:18px;align-items:start}
        .col{display:flex;flex-direction:column;gap:12px}
        .mapbox{height:min(62vh,620px);position:sticky;top:12px}
        .it{padding:12px 14px;display:grid;grid-template-columns:28px minmax(0,1fr);gap:4px 10px}
        .it.on{border-color:var(--ink)}
        .ck{width:26px;height:26px;border-radius:7px;border:2px solid var(--c);background:var(--panel);color:#fff;font-weight:700;display:grid;place-items:center;padding:0}
        .it.on .ck{background:var(--c)}
        .it .meta{display:flex;flex-wrap:wrap;gap:2px 10px;font-size:13px;color:var(--mute)}
        .it dl{margin:6px 0 0;font-size:14px;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 10px}
        .it dt{color:var(--mute)}.it dd{margin:0}
        .lnk{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:13px}.lnk a{min-height:28px;display:inline-flex;align-items:center}
        .tabs{display:none}
        .day{overflow:hidden}
        .dh{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:12px 14px;border-left:8px solid var(--dc);background:var(--soft)}
        .st{display:grid;grid-template-columns:70px minmax(0,1fr);gap:2px 12px;padding:8px 14px}
        .st .tm{font-size:24px;line-height:1;text-align:right}
        .st .tm small{display:block;font-size:13px;color:var(--mute)}
        .leg{grid-column:2;font-size:13px;color:var(--mute);border-left:2px dashed var(--line);padding:2px 0 2px 10px}
        .pill{font-size:13px;padding:2px 10px;border-radius:99px;color:#fff;white-space:nowrap}
        @media(max-width:980px){.dvg{grid-template-columns:minmax(0,1fr)}.mapbox{position:static;height:60vh}.tabs{display:flex;position:sticky;top:56px;z-index:10}.dvg[data-tab=list] .pMap,.dvg[data-tab=list] .pPlan,.dvg[data-tab=map] .pList,.dvg[data-tab=map] .pPlan,.dvg[data-tab=plan] .pList,.dvg[data-tab=plan] .pMap{display:none}}
      `}</style>

      <div className="dvh">
        <div style={{ display: "flex", flexDirection: "column", gap: 6, maxWidth: 760 }}>
          <h1 className="brand">{d.title}</h1>
          <p className="mute" style={{ margin: 0 }}>{d.intro}</p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} className="small">
            {[d.brief.travelers, d.brief.interests.join("、"), d.brief.pace, d.brief.budget, d.brief.transport].filter(Boolean).map((t, i) => (
              <span key={i} className="badge" style={{ background: "var(--soft)", color: "var(--ink)" }}>{t}</span>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn sm" onClick={() => openPdf("recs")}>导出推荐 PDF</button>
          {d.plan && <button className="btn sm" onClick={() => openPdf("plan")}>导出日程 PDF</button>}
          <button className="btn sm" onClick={() => { if (confirm(`删除“${d.title}”？`)) props.onDelete(); }}>删除</button>
        </div>
      </div>

      <div className="tabs seg" role="group" aria-label="视图" style={{ width: "100%" }}>
        {([["list", `推荐（已选 ${sel.ids.length}）`], ["map", "地图"], ["plan", "规划日程"]] as const).map(([k, l]) => (
          <button key={k} style={{ flex: 1 }} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>

      <div className="dvg" data-tab={tab}>
        {/* ---------------- list ---------------- */}
        <div className="col pList">
          <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索推荐" aria-label="搜索推荐" />
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button className="chip" aria-pressed={cat === "all"} onClick={() => setCat("all")}>全部 {d.items.length}</button>
            {d.categories.map((c) => (
              <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
                <i className="dot" style={{ background: c.color }} />{c.name} {d.items.filter((x) => x.category === c.id).length}
              </button>
            ))}
            <button className="chip" aria-pressed={cat === "sel"} onClick={() => setCat("sel")}>只看已选 {sel.ids.length}</button>
            {endedN > 0 && <button className="chip" aria-pressed={showEnded} onClick={() => setShowEnded(!showEnded)}>显示已结束的活动 {endedN}</button>}
          </div>
          {d.filterNote && <span className="small mute">{d.filterNote}。</span>}
          {shown.map((x) => {
            const on = sel.ids.includes(x.id);
            const c = catById[x.category]?.color || "#57606a";
            return (
              <div key={x.id} className={"card it" + (on ? " on" : "")} style={{ ["--c" as any]: c }} onMouseEnter={() => setFocus(null)}>
                <button className="ck" aria-pressed={on} aria-label={(on ? "取消选择 " : "选择 ") + x.name} onClick={() => toggle(x.id)}>{on ? "✓" : ""}</button>
                <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <button onClick={() => { setFocus(x.id); if (window.innerWidth <= 980) setTab("map"); }} style={{ all: "unset", cursor: "pointer", fontWeight: 500 }}>
                    {x.name} {x.localName && <span className="mute small">{x.localName}</span>}
                  </button>
                  <span style={{ fontSize: 14 }}>{x.why}</span>
                  <div className="meta">
                    <span>{catById[x.category]?.name}</span>
                    <span>约 {dur(x.durationHours)}</span>
                    <span>{TOD[x.timeOfDay]}</span>
                    {x.isDayTrip && <span>单程约 {dur(x.travelHoursFromCenter)}</span>}
                    {(x.availableFrom || x.availableTo) && <span>开放 {x.availableFrom || "…"} 至 {x.availableTo || "…"}</span>}
                    {x.closedWeekdays.length > 0 && <span>周{x.closedWeekdays.map((w) => WDN[w]).join("")}休息</span>}
                    {priceLabel(x, d.brief.currency) && <span>{priceLabel(x, d.brief.currency)}</span>}
                    {x.googlePrice && <span>Google 价位 {x.googlePrice}</span>}
                    {x.rating ? <span style={{ color: "var(--ink)" }}>{ratingLabel(x)}</span> : null}
                    {x.booking && <span className="badge">需预约</span>}
                    {isEnded(x) && <span className="badge" style={{ background: "var(--bad)" }}>已结束</span>}
                    {x.status === "CLOSED_TEMPORARILY" && <span className="badge" style={{ background: "var(--warn)" }}>暂停营业</span>}
                    {x.located === "ai" && <span title="Google 没有找到精确位置，坐标是 AI 估算的">位置为估算</span>}
                  </div>
                  <div className="lnk">
                    {links(x, d.brief.destination).map((l) => <a key={l.label} href={l.url} target="_blank" rel="noreferrer">{l.label}</a>)}
                  </div>
                  <details>
                    <summary className="small mute" style={{ cursor: "pointer", minHeight: 32, display: "flex", alignItems: "center" }}>详细介绍</summary>
                    <dl>
                      {([["是什么", x.details.what], ["怎么玩", x.details.how], ["时间", x.details.when], ["费用", x.details.cost], ["交通", x.details.transport], ["贴士", x.details.tips], ["预约", x.booking], ["地址", x.address]] as const)
                        .filter(([, v]) => v)
                        .map(([k, v]) => (
                          <Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>
                        ))}
                    </dl>
                  </details>
                </div>
              </div>
            );
          })}
          <div className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
            <b style={{ fontWeight: 500 }}>还想要更多推荐？</b>
            <div style={{ display: "flex", gap: 8 }}>
              <input className="input" value={more} onChange={(e) => setMore(e.target.value)} placeholder="比如：更多小众咖啡馆、适合雨天的地方" />
              <button className="btn" onClick={addMore} disabled={!!busy}>补充</button>
            </div>
          </div>
          {d.sources.length > 0 && (
            <details className="card" style={{ padding: 14 }}>
              <summary className="small" style={{ cursor: "pointer" }}>信息来源（{d.sources.length}）</summary>
              <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                {d.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a></li>)}
              </ul>
            </details>
          )}
        </div>

        {/* ---------------- map + plan ---------------- */}
        <div className="col">
          <div className="pMap col">
            {timeline.some((t) => t.stops.length) && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button className="chip" aria-pressed={dayView === "all"} onClick={() => setDayView("all")}>所有天的路线</button>
                {timeline.map((t, i) => t.stops.length ? (
                  <button key={t.date} className="chip" aria-pressed={dayView === t.date} onClick={() => setDayView(t.date)}>
                    <i className="dot" style={{ background: DAYC[i % DAYC.length] }} />{md(t.date)}
                  </button>
                ) : null)}
              </div>
            )}
            <div className="mapbox">
              <MapView items={d.items} categories={d.categories} selected={sel.ids} routes={mapRoutes} base={sel.base} focusId={focus} onToggle={toggle} onFocus={setFocus} center={{ lat: d.brief.centerLat, lng: d.brief.centerLng }} />
            </div>
          </div>

          <div className="pPlan col">
            <div className="card" style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
              <h2 style={{ fontSize: 20 }}>规划日程 <span className="mute small">已选 {sel.ids.length} 项{totalCost ? ` · 门票餐饮约 ${totalCost} ${d.brief.currency}/人` : ""}</span></h2>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "flex-end" }}>
                <label className="field">开始<input className="input" type="date" value={sel.start} onChange={(e) => setSel({ start: e.target.value, end: sel.end < e.target.value ? e.target.value : sel.end })} /></label>
                <label className="field">结束<input className="input" type="date" value={sel.end} min={sel.start} onChange={(e) => setSel({ end: e.target.value })} /></label>
                <div className="field">节奏
                  <div className="seg">{(["easy", "mid", "fast"] as const).map((p) => <button key={p} aria-pressed={sel.pace === p} onClick={() => setSel({ pace: p })}>{{ easy: "轻松", mid: "适中", fast: "紧凑" }[p]}</button>)}</div>
                </div>
                <div className="field">交通
                  <div className="seg">{(["transit", "drive"] as const).map((m) => <button key={m} aria-pressed={sel.mode === m} onClick={() => setSel({ mode: m })}>{m === "transit" ? "公共交通" : "自驾"}</button>)}</div>
                </div>
              </div>
              <div style={{ display: "flex", gap: 8, alignItems: "flex-end", flexWrap: "wrap" }}>
                <label className="field" style={{ flex: "1 1 240px" }}>住在哪里（酒店名或地址，可不填）
                  <input className="input" value={baseQ} onChange={(e) => setBaseQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && findBase()} placeholder="比如：京都站附近的酒店名" />
                </label>
                <button className="btn" onClick={findBase} disabled={!!busy}>定位</button>
              </div>
              {sel.base && <span className="small mute">住处：{sel.base.name}（{sel.base.address}）</span>}
              <label className="field">给 AI 的额外要求（可不填）
                <input className="input" value={sel.extra} onChange={(e) => setSel({ extra: e.target.value })} placeholder="比如：第一天下午才到；不想连续两天早起；晚餐想吃得好一点" maxLength={300} />
              </label>
              {sel.mode === "drive" && (
                <label className="small" style={{ display: "flex", gap: 8, alignItems: "center", minHeight: 36 }}>
                  <input type="checkbox" checked={sel.optimize} onChange={(e) => setSel({ optimize: e.target.checked })} /> 让 Google 再优化每天的停靠顺序（开车时有效）
                </label>
              )}
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <button className="btn acc" onClick={plan} disabled={!!busy || !sel.ids.length || !dates.length}>{d.plan ? "重新规划" : "AI 规划日程"}</button>
                {busy && <><span className="small"><span className="spin" /> {busy}</span><button className="btn sm" onClick={() => ctl.current?.abort()}>停止</button></>}
                {!sel.ids.length && <span className="small mute">先在推荐里勾选想去的地方</span>}
              </div>
              {err && <p className="small" style={{ margin: 0, color: "var(--bad)" }}>{err}</p>}
            </div>

            {d.plan && (
              <Schedule
                plan={d.plan}
                timeline={timeline}
                byId={byId}
                estimated={Object.values(d.routes || {}).some((r) => r.estimated)}
                booking={booking}
                currency={d.brief.currency}
                gmapsDay={gmapsDay}
                onShowDay={(date) => { setDayView(date); if (window.innerWidth <= 980) setTab("map"); }}
                onCopy={copyText}
                onReroute={reroute}
                onPdf={() => openPdf("plan")}
                cap={CAPS[sel.pace]}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function Schedule(props: {
  plan: Plan;
  timeline: TLDay[];
  byId: Record<string, Item>;
  estimated: boolean;
  booking: Item[];
  currency: string;
  cap: number;
  gmapsDay: (t: TLDay) => string;
  onShowDay: (date: string) => void;
  onCopy: () => void;
  onReroute: () => void;
  onPdf: () => void;
}) {
  const { plan, timeline } = props;
  const used = timeline.filter((t) => t.stops.length);
  const over = used.filter((t) => t.status.tone === "bad");
  const late = used.flatMap((t) => t.stops.filter((s) => s.late > 0.25).map((s) => ({ t, s })));
  const travel = used.reduce((a, t) => a + t.travel, 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div className="card" style={{ padding: 16, display: "grid", gridTemplateColumns: "minmax(0,1fr)", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <span className="brand" style={{ fontSize: 36, color: VERDICT_TONE[plan.verdict] || "var(--ink)" }}>{plan.verdict}</span>
          <span className="small mute">{used.length} 天有安排 · 路上合计 {dur(travel)}{props.estimated ? "（路程为估算）" : ""}</span>
        </div>
        <p style={{ margin: 0 }}>{plan.summary}</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          {used.map((t, i) => (
            <div key={t.date} style={{ display: "grid", gridTemplateColumns: "110px minmax(0,1fr) 64px", gap: 8, alignItems: "center", fontSize: 13 }}>
              <span>{md(t.date)}</span>
              <i style={{ display: "block", height: 10, borderRadius: 4, background: "var(--soft)", position: "relative", overflow: "hidden" }}>
                <u style={{ position: "absolute", inset: 0, width: `${Math.min(100, (t.load / t.cap) * 80)}%`, background: tone[t.status.tone], borderRadius: 4 }} />
              </i>
              <span style={{ textAlign: "right", whiteSpace: "nowrap" }}>{dur(t.load)}</span>
            </div>
          ))}
        </div>
        <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14, display: "flex", flexDirection: "column", gap: 4 }}>
          {over.map((t) => <li key={"o" + t.date} style={{ color: "var(--bad)" }}>{md(t.date)} 共约 {dur(t.load)}，超过你选的节奏（{t.cap} 小时），建议移走一两项或改成“紧凑”。</li>)}
          {late.map(({ t, s }) => <li key={"l" + s.item.id} style={{ color: "var(--warn)" }}>{md(t.date)} 按实际路程，到“{s.item.name}”会比计划晚约 {Math.round(s.late * 60)} 分钟，已顺延后面的时间。</li>)}
          {plan.warnings.map((w, i) => <li key={"w" + i}>{w}</li>)}
          {plan.unplaced.map((u) => <li key={"u" + u.id} style={{ color: "var(--bad)" }}>没排进去：{props.byId[u.id]?.name || u.id}——{u.reason}</li>)}
          {plan.tips.map((w, i) => <li key={"t" + i} style={{ color: "var(--ok)" }}>建议：{w}</li>)}
        </ul>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn sm pri" onClick={props.onPdf}>导出日程 PDF</button>
          <button className="btn sm" onClick={props.onCopy}>复制文字版</button>
          <button className="btn sm" onClick={props.onReroute}>重新计算路线</button>
        </div>
      </div>

      {props.booking.length > 0 && (
        <div className="card" style={{ padding: 14 }}>
          <b style={{ fontWeight: 500 }}>需要提前预约 / 买票</b>
          <ul className="small" style={{ margin: "6px 0 0", paddingLeft: 18 }}>
            {props.booking.map((x) => <li key={x.id}>{x.name}：{x.booking}</li>)}
          </ul>
        </div>
      )}

      {timeline.map((t, i) => !t.stops.length ? null : (
        <div key={t.date} className="card day">
          <div className="dh" style={{ ["--dc" as any]: DAYC[i % DAYC.length] }}>
            <h3 style={{ fontSize: 18 }}>{md(t.date)}{t.title ? ` · ${t.title}` : ""}</h3>
            <span className="pill" style={{ background: tone[t.status.tone] }}>{t.status.label} · {dur(t.load)}</span>
            <span style={{ flex: 1 }} />
            <button className="btn sm" onClick={() => props.onShowDay(t.date)}>在地图上看</button>
            <a className="btn sm" href={props.gmapsDay(t)} target="_blank" rel="noreferrer">Google 地图导航</a>
          </div>
          <div style={{ padding: "6px 0 10px" }}>
            {t.startPoint && <div className="st"><span /><span className="small mute">从{t.startPoint.name || "住处"}出发</span></div>}
            {t.stops.map((s) => (
              <div key={s.item.id}>
                {s.legBefore && s.legBefore.minutes > 0 && (
                  <div className="st"><span /><span className="leg">{modeLabel[s.legBefore.mode]}约 {s.legBefore.minutes} 分钟 · {s.legBefore.km.toFixed(1)} km</span></div>
                )}
                <div className="st">
                  <div className="tm num">{hm(s.start)}<small>{hm(s.end)}</small></div>
                  <div>
                    <div style={{ fontWeight: 500 }}>{s.item.name}</div>
                    {s.note && <div className="small mute">{s.note}</div>}
                    {s.late > 0.25 && <div className="small" style={{ color: "var(--warn)" }}>比计划晚 {Math.round(s.late * 60)} 分钟</div>}
                  </div>
                </div>
              </div>
            ))}
            {t.legBack && <div className="st"><span /><span className="leg">回住处：{modeLabel[t.legBack.mode]}约 {t.legBack.minutes} 分钟</span></div>}
            {t.overnight && <div className="st"><span /><span className="small mute">当晚住在 {t.overnight}</span></div>}
          </div>
        </div>
      ))}
    </div>
  );
}
