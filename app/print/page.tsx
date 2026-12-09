"use client";
// Printable pages for "导出推荐 PDF" and "导出日程 PDF". The browser's print dialog saves them as PDF
// (text stays selectable and links stay clickable). Data comes from this browser's saved destinations.
import { Fragment, useEffect, useState } from "react";
import { dateRange, dur, hm, loadDestinations, md } from "@/lib/client";
import { isEnded, links, priceLabel, ratingLabel } from "@/lib/display";
import { modeLabel } from "@/lib/geo";
import { nativeApp, printPage } from "@/lib/native";
import { buildTimeline, type TLDay } from "@/lib/timeline";
import type { Destination, Item } from "@/lib/types";

const DAYC = ["#1f6feb", "#e8552d", "#0f8a7e", "#8250df", "#bf3989", "#9a6700", "#2f6b3a", "#d1242f"];
const TOD: Record<string, string> = { morning: "上午", daytime: "白天", evening: "晚上", lunch: "午餐", dinner: "晚餐", anytime: "随时" };
const WDN = "日一二三四五六";
const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";
const hex = (c: string) => "0x" + c.replace("#", "");

/** Google Static Maps image URL (needs "Maps Static API" enabled for the browser key); kept under the URL length limit. */
function staticMap(markers: { lat: number; lng: number; color: string; label?: string }[], paths: { color: string; enc?: string[]; pts?: { lat: number; lng: number }[] }[] = []) {
  if (!KEY || !markers.length) return "";
  const base = `https://maps.googleapis.com/maps/api/staticmap?size=640x360&scale=2&language=zh-CN&key=${KEY}`;
  const mk = markers.map((m) => `&markers=${encodeURIComponent(`size:${m.label ? "mid" : "small"}|color:${hex(m.color)}${m.label ? "|label:" + m.label : ""}|${m.lat.toFixed(5)},${m.lng.toFixed(5)}`)}`).join("");
  let url = base + mk;
  for (const p of paths) {
    const encPart = (p.enc || []).map((e) => `&path=${encodeURIComponent(`color:${hex(p.color)}cc|weight:4|enc:${e}`)}`).join("");
    const ptsPart = p.pts && p.pts.length > 1 ? `&path=${encodeURIComponent(`color:${hex(p.color)}cc|weight:3|` + p.pts.map((x) => `${x.lat.toFixed(5)},${x.lng.toFixed(5)}`).join("|"))}` : "";
    url += encPart && (url + encPart).length < 15000 ? encPart : ptsPart;
  }
  return url.length < 16000 ? url : base + mk;
}

function Img({ src, alt }: { src: string; alt: string }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return null;
  return <img className="map" src={src} alt={alt} onError={() => setBad(true)} />;
}

function Links({ x, city }: { x: Item; city: string }) {
  return (
    <p className="links">
      {links(x, city).map((l) => (
        <a key={l.label} href={l.url}>{l.label}</a>
      ))}
    </p>
  );
}

function ItemBlock({ x, d, n }: { x: Item; d: Destination; n?: number }) {
  const cur = d.brief.currency;
  const meta = [
    `约 ${dur(x.durationHours)}`,
    TOD[x.timeOfDay],
    priceLabel(x, cur),
    x.googlePrice ? `Google 价位 ${x.googlePrice}` : "",
    ratingLabel(x),
    x.isDayTrip ? `单程约 ${dur(x.travelHoursFromCenter)}` : "",
    x.availableFrom || x.availableTo ? `开放 ${x.availableFrom || "…"} 至 ${x.availableTo || "…"}` : "",
    x.closedWeekdays.length ? `周${x.closedWeekdays.map((w) => WDN[w]).join("")}休息` : "",
    x.booking ? "需预约" : "",
  ].filter(Boolean);
  const rows = [
    ["是什么", x.details.what],
    ["怎么玩", x.details.how],
    ["时间", x.details.when],
    ["费用", x.details.cost],
    ["交通", x.details.transport],
    ["贴士", x.details.tips],
    ["预约", x.booking],
    ["地址", x.address],
  ].filter(([, v]) => v);
  return (
    <section className="item">
      <h3>
        {n !== undefined && <span className="n">{n}</span>}
        {x.name} {x.localName && <small>{x.localName}</small>}
      </h3>
      <p className="why">{x.why}</p>
      <p className="meta">{meta.join(" · ")}</p>
      <dl>
        {rows.map(([k, v]) => (
          <Fragment key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </Fragment>
        ))}
      </dl>
      <Links x={x} city={d.brief.destination} />
    </section>
  );
}

function Recs({ d }: { d: Destination }) {
  const items = d.items.filter((x) => !isEnded(x));
  const cats = d.categories.filter((c) => items.some((x) => x.category === c.id));
  const map = staticMap(items.slice(0, 60).map((x) => ({ lat: x.lat, lng: x.lng, color: cats.find((c) => c.id === x.category)?.color || "#57606a" })));
  return (
    <>
      <header>
        <p className="kicker">TripMate 推荐清单 · {new Date().toLocaleDateString("zh-CN")}</p>
        <h1>{d.title}</h1>
        <p>{d.intro}</p>
        <p className="meta">{[d.brief.startDate && `${d.brief.startDate} 至 ${d.brief.endDate}`, d.brief.travelers, d.brief.interests.join("、"), d.brief.budget].filter(Boolean).join(" · ")}</p>
        <p className="meta">共 {items.length} 个推荐：{cats.map((c) => `${c.name} ${items.filter((x) => x.category === c.id).length}`).join("、")}</p>
      </header>
      <Img src={map} alt="所有推荐的位置" />
      {cats.length > 0 && (
        <p className="legend">
          {cats.map((c) => (
            <span key={c.id}>
              <i style={{ background: c.color }} />
              {c.name}
            </span>
          ))}
        </p>
      )}
      {cats.map((c) => (
        <Fragment key={c.id}>
          <h2 style={{ borderColor: c.color }}>{c.name}</h2>
          {items.filter((x) => x.category === c.id).map((x) => <ItemBlock key={x.id} x={x} d={d} />)}
        </Fragment>
      ))}
      {d.sources.length > 0 && (
        <>
          <h2>信息来源</h2>
          <ul className="src">
            {d.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url}>{s.title || s.url}</a>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function gmapsDay(t: TLDay, d: Destination) {
  const sel = d.selection;
  const pts = (t.startPoint ? [t.startPoint] : []).concat(t.stops.map((s) => ({ lat: s.item.lat, lng: s.item.lng, name: s.item.name })));
  if (t.legBack && sel.base) pts.push({ ...sel.base });
  const f = (p: { lat: number; lng: number }) => `${p.lat},${p.lng}`;
  if (pts.length < 2) return `https://www.google.com/maps/search/?api=1&query=${f(pts[0])}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${f(pts[0])}&destination=${f(pts[pts.length - 1])}&waypoints=${encodeURIComponent(pts.slice(1, -1).slice(0, 9).map(f).join("|"))}&travelmode=${sel.mode === "drive" ? "driving" : "transit"}`;
}

function PlanDoc({ d }: { d: Destination }) {
  const plan = d.plan!;
  const sel = d.selection;
  const byId = Object.fromEntries(d.items.map((x) => [x.id, x]));
  const tl = buildTimeline(plan, byId, d.routes || {}, sel.base, sel.pace, sel.mode).filter((t) => t.stops.length);
  const chosen = sel.ids.map((id) => byId[id]).filter(Boolean);
  const booking = chosen.filter((x) => x.booking || x.bookingUrl);
  const cost = chosen.reduce((s, x) => s + (x.costPerPerson || 0), 0);
  const travel = tl.reduce((a, t) => a + t.travel, 0);
  return (
    <>
      <header>
        <p className="kicker">TripMate 行程 · {new Date().toLocaleDateString("zh-CN")}</p>
        <h1>{d.title} · {md(sel.start)} – {md(sel.end)}</h1>
        <p className="meta">
          {dateRange(sel.start, sel.end).length} 天 · {chosen.length} 个地点 · {sel.mode === "drive" ? "自驾" : "公共交通"} · 节奏{{ easy: "轻松", mid: "适中", fast: "紧凑" }[sel.pace]}
          {sel.base ? ` · 住在 ${sel.base.name}` : ""}
        </p>
        <p>
          <b>总评：{plan.verdict}。</b>
          {plan.summary}
        </p>
        <p className="meta">
          路上合计约 {dur(travel)}{cost ? ` · 门票和餐饮约 ${Math.round(cost)} ${d.brief.currency}/人` : ""}
        </p>
      </header>

      {(plan.warnings.length > 0 || plan.unplaced.length > 0 || plan.tips.length > 0) && (
        <ul className="notes">
          {plan.warnings.map((w, i) => <li key={"w" + i}>注意：{w}</li>)}
          {plan.unplaced.map((u) => <li key={"u" + u.id}>没排进去：{byId[u.id]?.name || u.id}——{u.reason}</li>)}
          {plan.tips.map((w, i) => <li key={"t" + i}>建议：{w}</li>)}
        </ul>
      )}

      {booking.length > 0 && (
        <>
          <h2>需要提前预约 / 买票</h2>
          <ul className="notes">
            {booking.map((x) => (
              <li key={x.id}>
                {x.name}：{x.booking || "可在线预订"}
                {x.bookingUrl && (
                  <>
                    {" "}
                    <a href={x.bookingUrl}>预订链接</a>
                  </>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {tl.map((t, i) => {
        const color = DAYC[d.plan!.days.findIndex((x) => x.date === t.date) % DAYC.length];
        const r = d.routes?.[t.date];
        const markers = [
          ...(t.startPoint ? [{ ...t.startPoint, color: "#15171c", label: "H" }] : []),
          ...t.stops.map((s, j) => ({ lat: s.item.lat, lng: s.item.lng, color, label: j < 9 ? String(j + 1) : undefined })),
        ];
        const map = staticMap(markers, [{ color, enc: r && !r.estimated ? r.polylines : undefined, pts: markers }]);
        return (
          <section className="day" key={t.date}>
            <h2 style={{ borderColor: color }}>
              {md(t.date)}
              {t.title ? ` · ${t.title}` : ""}
              <small>
                {" "}
                {t.status.label} · 约 {dur(t.load)}
              </small>
            </h2>
            <Img src={map} alt={`${md(t.date)} 的路线`} />
            <p className="links">
              <a href={gmapsDay(t, d)}>用 Google 地图导航这一天</a>
            </p>
            {t.startPoint && <p className="meta">从{t.startPoint.name || "住处"}出发</p>}
            {t.stops.map((s, j) => (
              <Fragment key={s.item.id}>
                {s.legBefore && s.legBefore.minutes > 0 && (
                  <p className="leg">
                    ↓ {modeLabel[s.legBefore.mode]}约 {s.legBefore.minutes} 分钟 · {s.legBefore.km.toFixed(1)} km
                  </p>
                )}
                <div className="stop">
                  <div className="tm">
                    {hm(s.start)}
                    <small>{hm(s.end)}</small>
                  </div>
                  <div>
                    <h3>
                      <span className="n" style={{ background: color }}>{j + 1}</span>
                      {s.item.name} {s.item.localName && <small>{s.item.localName}</small>}
                    </h3>
                    {s.note && <p>{s.note}</p>}
                    <p className="meta">
                      {[priceLabel(s.item, d.brief.currency), ratingLabel(s.item), s.item.booking ? "需预约：" + s.item.booking : "", s.item.address].filter(Boolean).join(" · ")}
                    </p>
                    {s.item.details.tips && <p className="meta">贴士：{s.item.details.tips}</p>}
                    <Links x={s.item} city={d.brief.destination} />
                  </div>
                </div>
              </Fragment>
            ))}
            {t.legBack && <p className="leg">↓ 回住处：{modeLabel[t.legBack.mode]}约 {t.legBack.minutes} 分钟</p>}
            {t.overnight && <p className="meta">当晚住在 {t.overnight}</p>}
          </section>
        );
      })}
    </>
  );
}

export default function PrintPage() {
  const [d, setD] = useState<Destination | null | undefined>(undefined);
  const [kind, setKind] = useState<"recs" | "plan">("recs");
  useEffect(() => {
    const p = new URLSearchParams(location.search);
    const k = p.get("kind") === "plan" ? "plan" : "recs";
    const found = loadDestinations().find((x) => x.id === p.get("id")) || null;
    setKind(k);
    setD(found);
    if (found) {
      const title = `${found.title} ${k === "plan" ? "行程" : "推荐清单"}`;
      document.title = title;
      // Give the map images a moment to load, then open the print dialog once.
      const t = setTimeout(() => printPage(title), 1800);
      return () => clearTimeout(t);
    }
  }, []);

  if (d === undefined) return null;
  return (
    <div className="doc">
      <style>{`
        html,body{background:#fff!important;color:#15171c!important}
        .doc{max-width:820px;margin:0 auto;padding:28px 28px 60px;font-size:13.5px;line-height:1.55;color:#15171c;background:#fff}
        .bar{position:sticky;top:0;background:#fff;border-bottom:1px solid #ddd;padding:10px 0;margin-bottom:16px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;z-index:2}
        .bar button{font:inherit;padding:8px 16px;border-radius:8px;border:0;background:#15171c;color:#fff;cursor:pointer}
        .bar span{color:#555;font-size:13px}
        header{border-bottom:2px solid #15171c;padding-bottom:12px;margin-bottom:14px}
        .kicker{color:#e8552d;font-weight:600;margin:0;font-size:12px;letter-spacing:.04em}
        h1{font-size:28px;margin:4px 0 6px;line-height:1.2}
        h2{font-size:18px;margin:22px 0 10px;padding-left:10px;border-left:6px solid #15171c;break-after:avoid}
        h2 small{font-size:13px;color:#555;font-weight:400}
        h3{font-size:15px;margin:0 0 2px;display:flex;gap:8px;align-items:baseline;flex-wrap:wrap}
        h3 small{color:#666;font-weight:400}
        p{margin:2px 0}
        .meta{color:#555;font-size:12.5px}
        .why{margin:2px 0 3px}
        .item{border-bottom:1px solid #e3e3e3;padding:9px 0;break-inside:avoid}
        dl{display:grid;grid-template-columns:52px 1fr;gap:1px 10px;margin:5px 0;font-size:12.5px}
        dt{color:#777}dd{margin:0}
        .links{display:flex;gap:4px 14px;flex-wrap:wrap;font-size:12.5px;margin-top:3px}
        a{color:#1f6feb;text-decoration:none}
        .map{width:100%;border-radius:8px;border:1px solid #ddd;margin:6px 0 4px;display:block}
        .legend{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px}
        .legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px;vertical-align:middle}
        .notes{margin:6px 0;padding-left:18px}
        .day{break-before:page}
        .day:first-of-type{break-before:auto}
        .stop{display:grid;grid-template-columns:58px 1fr;gap:10px;padding:7px 0;border-bottom:1px solid #eee;break-inside:avoid}
        .tm{font-size:18px;font-weight:600;text-align:right;line-height:1.1}
        .tm small{display:block;font-size:12px;color:#777;font-weight:400}
        .n{display:inline-grid;place-items:center;min-width:20px;height:20px;border-radius:10px;background:#15171c;color:#fff;font-size:11px;padding:0 5px}
        .leg{color:#777;font-size:12px;margin:2px 0 2px 68px}
        .src{font-size:12px;padding-left:18px;word-break:break-all}
        @page{size:A4;margin:14mm 12mm}
        @media print{.bar{display:none}.doc{padding:0;max-width:none}}
      `}</style>
      <div className="bar">
        <button onClick={() => printPage(d ? `${d.title} ${kind === "plan" ? "行程" : "推荐清单"}` : undefined)}>保存为 PDF</button>
        {typeof window !== "undefined" && nativeApp() ? (
          <span>在打印窗口顶部把打印机选成“另存为 PDF”，再点 PDF 图标保存。按返回键回到 TripMate。</span>
        ) : (
          <span>在打印窗口里把“目标打印机”选成“另存为 PDF”。手机上：分享 → 打印 → 再分享即可存成 PDF。</span>
        )}
      </div>
      {!d ? (
        <p>找不到这个目的地。请回到 TripMate，在同一个浏览器里重新点“导出 PDF”。</p>
      ) : kind === "plan" && !d.plan ? (
        <p>这个目的地还没有排日程。请先在 TripMate 里点“AI 规划日程”。</p>
      ) : kind === "plan" ? (
        <PlanDoc d={d} />
      ) : (
        <Recs d={d} />
      )}
    </div>
  );
}
