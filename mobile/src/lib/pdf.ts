// PDF export for the recommendation list and the itinerary: HTML -> expo-print -> share sheet (save to Files, send, etc.).
import { File, Paths } from "expo-file-system";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import { KEYS } from "./config";
import { decodePolyline, modeLabel } from "./geo";
import { isEnded, linksFor, priceLabel, ratingLabel } from "./links";
import { isMainland } from "./places";
import { buildTimeline, type TLDay } from "./timeline";
import type { Destination, Item } from "./types";
import { dateRange, dur, hm, md } from "./util";

const DAYC = ["#1f6feb", "#e8552d", "#0f8a7e", "#8250df", "#bf3989", "#9a6700", "#2f6b3a", "#d1242f"];
const TOD: Record<string, string> = { morning: "上午", daytime: "白天", evening: "晚上", lunch: "午餐", dinner: "晚餐", anytime: "随时" };
const WDN = "日一二三四五六";
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const hex = (c: string) => c.replace("#", "");

type M = { lat: number; lng: number; color: string; label?: string };

/** Static map image URL: 高德 for mainland destinations, Google elsewhere (needs the optional static-map key). */
function staticMap(mainland: boolean, markers: M[], paths: { color: string; pts: { lat: number; lng: number }[] }[] = []) {
  if (!markers.length) return "";
  if (mainland && KEYS.amapWeb) {
    const mk = markers
      .slice(0, 50)
      .map((m) => `mid,0x${hex(m.color)},${m.label && /^[0-9A-Z]$/.test(m.label) ? m.label : ""}:${m.lng.toFixed(6)},${m.lat.toFixed(6)}`)
      .join("|");
    const pa = paths
      .map((p) => {
        const step = Math.max(1, Math.ceil(p.pts.length / 80));
        return `5,0x${hex(p.color)},0.9,,:` + p.pts.filter((_, i) => i % step === 0).map((x) => `${x.lng.toFixed(5)},${x.lat.toFixed(5)}`).join(";");
      })
      .join("|");
    return `https://restapi.amap.com/v3/staticmap?size=750*420&scale=2&markers=${encodeURIComponent(mk)}${pa ? `&paths=${encodeURIComponent(pa)}` : ""}&key=${KEYS.amapWeb}`;
  }
  if (!KEYS.googleRest) return "";
  let url = `https://maps.googleapis.com/maps/api/staticmap?size=640x360&scale=2&language=zh-CN&key=${KEYS.googleRest}`;
  url += markers.map((m) => `&markers=${encodeURIComponent(`size:${m.label ? "mid" : "small"}|color:0x${hex(m.color)}${m.label ? "|label:" + m.label : ""}|${m.lat.toFixed(5)},${m.lng.toFixed(5)}`)}`).join("");
  for (const p of paths) {
    const step = Math.max(1, Math.ceil(p.pts.length / 100));
    url += `&path=${encodeURIComponent(`color:0x${hex(p.color)}cc|weight:4|` + p.pts.filter((_, i) => i % step === 0).map((x) => `${x.lat.toFixed(5)},${x.lng.toFixed(5)}`).join("|"))}`;
  }
  return url.length < 15000 ? url : "";
}

/** Download an image and inline it, so the PDF never prints before the image has loaded. */
async function inline(url: string): Promise<string> {
  if (!url) return "";
  try {
    const r = await fetch(url);
    if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image")) return "";
    const blob = await r.blob();
    return await new Promise<string>((res) => {
      const fr = new FileReader();
      fr.onload = () => res(String(fr.result || ""));
      fr.onerror = () => res("");
      fr.readAsDataURL(blob);
    });
  } catch {
    return "";
  }
}

const img = (src: string, alt: string) => (src ? `<img class="map" src="${src}" alt="${esc(alt)}"/>` : "");

function linkRow(x: Item, d: Destination) {
  return `<p class="links">${linksFor(x, d.brief)
    .map((l) => `<a href="${esc(l.urls[l.urls.length - 1])}">${esc(l.label)}</a>`)
    .join("")}</p>`;
}

function itemBlock(x: Item, d: Destination) {
  const cur = d.brief.currency;
  const meta = [
    `约 ${dur(x.durationHours)}`,
    TOD[x.timeOfDay],
    priceLabel(x, cur),
    x.googlePrice ? `参考价位 ${x.googlePrice}` : "",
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
  return `<section class="item"><h3>${esc(x.name)} ${x.localName ? `<small>${esc(x.localName)}</small>` : ""}</h3>
<p>${esc(x.why)}</p><p class="meta">${esc(meta.join(" · "))}</p>
<dl>${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>${linkRow(x, d)}</section>`;
}

const CSS = `
*{box-sizing:border-box}body{font-family:-apple-system,"Noto Sans SC","PingFang SC",sans-serif;color:#15171c;font-size:12.5px;line-height:1.55;margin:0}
@page{margin:14mm 12mm}
header{border-bottom:2px solid #15171c;padding-bottom:10px;margin-bottom:12px}
.kicker{color:#e8552d;font-weight:600;margin:0;font-size:11px}
h1{font-size:24px;margin:4px 0 6px;line-height:1.2}
h2{font-size:16px;margin:20px 0 8px;padding-left:9px;border-left:6px solid #15171c;page-break-after:avoid}
h2 small{font-size:12px;color:#555;font-weight:400}
h3{font-size:14px;margin:0 0 2px}h3 small{color:#666;font-weight:400}
p{margin:2px 0}.meta{color:#555;font-size:11.5px}
.item{border-bottom:1px solid #e3e3e3;padding:8px 0;page-break-inside:avoid}
dl{display:grid;grid-template-columns:48px 1fr;gap:1px 8px;margin:4px 0;font-size:11.5px}dt{color:#777}dd{margin:0}
.links a{color:#1f6feb;text-decoration:none;margin-right:12px;font-size:11.5px}
.map{width:100%;border-radius:8px;border:1px solid #ddd;margin:6px 0}
.legend span{margin-right:12px;font-size:11.5px}.legend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px}
.day{page-break-before:always}.day.first{page-break-before:auto}
.stop{display:grid;grid-template-columns:52px 1fr;gap:9px;padding:6px 0;border-bottom:1px solid #eee;page-break-inside:avoid}
.tm{font-size:16px;font-weight:600;text-align:right;line-height:1.1}.tm small{display:block;font-size:11px;color:#777;font-weight:400}
.n{display:inline-block;min-width:18px;height:18px;border-radius:9px;color:#fff;font-size:10.5px;text-align:center;line-height:18px;margin-right:5px;padding:0 4px}
.leg{color:#777;font-size:11px;margin:2px 0 2px 61px}
ul{padding-left:18px;margin:6px 0}.src{font-size:11px;word-break:break-all}
`;

function wrap(title: string, body: string) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${esc(title)}</title><style>${CSS}</style></head><body>${body}</body></html>`;
}

export async function recsHtml(d: Destination) {
  const items = d.items.filter((x) => !isEnded(x));
  const cats = d.categories.filter((c) => items.some((x) => x.category === c.id));
  const map = await inline(staticMap(isMainland(d.brief), items.slice(0, 50).map((x) => ({ lat: x.lat, lng: x.lng, color: cats.find((c) => c.id === x.category)?.color || "#57606a" }))));
  return wrap(
    `${d.title} 推荐清单`,
    `<header><p class="kicker">TripMate 推荐清单 · ${new Date().toLocaleDateString("zh-CN")}</p><h1>${esc(d.title)}</h1><p>${esc(d.intro)}</p>
<p class="meta">共 ${items.length} 个推荐：${esc(cats.map((c) => `${c.name} ${items.filter((x) => x.category === c.id).length}`).join("、"))}</p></header>
${img(map, "推荐位置")}
<p class="legend">${cats.map((c) => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join("")}</p>
${cats.map((c) => `<h2 style="border-color:${c.color}">${esc(c.name)}</h2>${items.filter((x) => x.category === c.id).map((x) => itemBlock(x, d)).join("")}`).join("")}
${d.sources.length ? `<h2>信息来源</h2><ul class="src">${d.sources.map((s) => `<li><a href="${esc(s.url)}">${esc(s.title || s.url)}</a></li>`).join("")}</ul>` : ""}`,
  );
}

export async function planHtml(d: Destination) {
  const plan = d.plan!;
  const sel = d.selection;
  const byId = Object.fromEntries(d.items.map((x) => [x.id, x]));
  const tl: TLDay[] = buildTimeline(plan, byId, d.routes || {}, sel.base, sel.pace, sel.mode, sel.noReturn).filter((t) => t.stops.length);
  const chosen = sel.ids.map((id) => byId[id]).filter(Boolean);
  const booking = chosen.filter((x) => x.booking || x.bookingUrl);
  const cost = chosen.reduce((s, x) => s + (x.costPerPerson || 0), 0);
  const travel = tl.reduce((a, t) => a + t.travel, 0);
  const mainland = isMainland(d.brief);

  const dayHtml = await Promise.all(
    tl.map(async (t, i) => {
      const color = DAYC[plan.days.findIndex((x) => x.date === t.date) % DAYC.length];
      const r = d.routes?.[t.date];
      const markers: M[] = [
        ...(t.startPoint ? [{ lat: t.startPoint.lat, lng: t.startPoint.lng, color: "#15171c", label: "H" }] : []),
        ...t.stops.map((s, j) => ({ lat: s.item.lat, lng: s.item.lng, color, label: j < 9 ? String(j + 1) : undefined })),
      ];
      const pts = r ? r.polylines.flatMap((p) => decodePolyline(p).map((x) => ({ lat: x.latitude, lng: x.longitude }))) : markers;
      const map = await inline(staticMap(mainland, markers, [{ color, pts }]));
      return `<section class="day ${i === 0 ? "first" : ""}"><h2 style="border-color:${color}">${esc(md(t.date))}${t.title ? ` · ${esc(t.title)}` : ""} <small>${esc(t.status.label)} · 约 ${dur(t.load)}</small></h2>
${img(map, md(t.date) + " 路线")}
${t.startPoint ? `<p class="meta">从${esc(t.startPoint.name || "住处")}出发</p>` : ""}
${t.stops
  .map(
    (s, j) => `${s.legBefore && s.legBefore.minutes > 0 ? `<p class="leg">↓ ${modeLabel[s.legBefore.mode]}约 ${s.legBefore.minutes} 分钟 · ${s.legBefore.km.toFixed(1)} km</p>` : ""}
<div class="stop"><div class="tm">${hm(s.start)}<small>${hm(s.end)}</small></div><div>
<h3><span class="n" style="background:${color}">${j + 1}</span>${esc(s.item.name)} ${s.item.localName ? `<small>${esc(s.item.localName)}</small>` : ""}</h3>
${s.note ? `<p>${esc(s.note)}</p>` : ""}
<p class="meta">${esc([priceLabel(s.item, d.brief.currency), ratingLabel(s.item), s.item.booking ? "需预约：" + s.item.booking : "", s.item.address].filter(Boolean).join(" · "))}</p>
${s.item.details.tips ? `<p class="meta">贴士：${esc(s.item.details.tips)}</p>` : ""}${linkRow(s.item, d)}</div></div>`,
  )
  .join("")}
${t.legBack ? `<p class="leg">↓ 回住处：${modeLabel[t.legBack.mode]}约 ${t.legBack.minutes} 分钟</p>` : ""}
${t.overnight ? `<p class="meta">当晚住在 ${esc(t.overnight)}</p>` : ""}</section>`;
    }),
  );

  return wrap(
    `${d.title} 行程`,
    `<header><p class="kicker">TripMate 行程 · ${new Date().toLocaleDateString("zh-CN")}</p><h1>${esc(d.title)} · ${esc(md(sel.start))} – ${esc(md(sel.end))}</h1>
<p class="meta">${dateRange(sel.start, sel.end).length} 天 · ${chosen.length} 个地点 · ${sel.mode === "drive" ? "自驾" : "公共交通"} · 节奏${{ easy: "轻松", mid: "适中", fast: "紧凑" }[sel.pace]}${sel.base ? ` · 住在 ${esc(sel.base.name)}` : ""}</p>
<p><b>总评：${esc(plan.verdict)}。</b>${esc(plan.summary)}</p>
<p class="meta">路上合计约 ${dur(travel)}${cost ? ` · 门票和餐饮约 ${Math.round(cost)} ${esc(d.brief.currency)}/人` : ""}</p></header>
${plan.warnings.length || plan.unplaced.length || plan.tips.length ? `<ul>${plan.warnings.map((w) => `<li>注意：${esc(w)}</li>`).join("")}${plan.unplaced.map((u) => `<li>没排进去：${esc(byId[u.id]?.name || u.id)}——${esc(u.reason)}</li>`).join("")}${plan.tips.map((w) => `<li>建议：${esc(w)}</li>`).join("")}</ul>` : ""}
${booking.length ? `<h2>需要提前预约 / 买票</h2><ul>${booking.map((x) => `<li>${esc(x.name)}：${esc(x.booking || "可在线预订")}${x.bookingUrl ? ` <a href="${esc(x.bookingUrl)}">预订链接</a>` : ""}</li>`).join("")}</ul>` : ""}
${dayHtml.join("")}`,
  );
}

/** Render to PDF and open the share sheet (save to Files / Drive, send via WeChat, etc.). */
export async function exportPdf(html: string, fileName: string) {
  const { uri } = await Print.printToFileAsync({ html, width: 595, height: 842 });
  let out = uri;
  try {
    const target = new File(Paths.cache, fileName.replace(/[\\/:*?"<>|]/g, " ") + ".pdf");
    await new File(uri).copy(target, { overwrite: true });
    out = target.uri;
  } catch {
    /* keep the generated name */
  }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(out, { mimeType: "application/pdf", dialogTitle: fileName, UTI: "com.adobe.pdf" });
  return out;
}
