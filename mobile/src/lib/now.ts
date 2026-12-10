// "现在去哪玩" (P 人模式): from where the user is right now, build a ready-to-go outing of a few hours —
// an ordered route with times, real travel legs, and a few alternatives to swap in.
import { research, structured, type Signal } from "./ai";
import { demoRecommendations } from "./demo";
import { km } from "./geo";
import type { Here } from "./here";
import { hostOf, locateItems, planRoutes, type Progress } from "./pipeline";
import { nowSchema } from "./schemas";
import type { Brief, Category, Destination, Item, NowInfo, Plan } from "./types";
import { hm, uid, ymd } from "./util";

const WD = "日一二三四五六";
const PALETTE = ["#1f6feb", "#d1242f", "#8250df", "#0f8a7e", "#e36209", "#7d4e24", "#bf3989", "#2f6b3a", "#9a6700", "#57606a"];
const MOVE = { walk: "步行为主（单程最好不超过 20 分钟）", transit: "公共交通 + 步行（单程最好不超过 30 分钟）", drive: "开车或打车（单程最好不超过 30 分钟）" };

export interface NowAsk {
  here: Here;
  startAt: Date;
  hours: number;
  info: NowInfo;
}

const toHm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

function briefFor(a: NowAsk): Brief {
  const day = ymd(a.startAt);
  return {
    destination: a.here.city || a.here.name,
    country: a.here.country,
    centerLat: a.here.lat,
    centerLng: a.here.lng,
    startDate: day,
    endDate: day,
    travelers: a.info.who,
    interests: a.info.wants,
    pace: "适中",
    budget: a.info.budget,
    transport: a.info.move === "drive" ? "自驾/打车" : a.info.move === "walk" ? "步行" : "公共交通",
    stayArea: a.here.name,
    notes: a.info.extra,
    currency: "",
  };
}

function context(a: NowAsk) {
  const end = new Date(+a.startAt + a.hours * 3600e3);
  return `用户现在在：${a.here.name}（${a.here.city || ""}，${a.here.country || ""}），坐标 ${a.here.lat.toFixed(5)},${a.here.lng.toFixed(5)}。
时间：${ymd(a.startAt)}（周${WD[a.startAt.getDay()]}）${toHm(a.startAt)} 出发，大约玩 ${a.info.duration}，${toHm(end)} 前结束。
天气：${a.info.weather || "未知"}
同行：${a.info.who}；想做：${a.info.wants.join("、") || "都可以"}；预算：${a.info.budget}；交通：${MOVE[a.info.move]}。
其他要求：${a.info.extra || "无"}`;
}

export async function nowPlan(key: string, a: NowAsk, o: { onProgress?: Progress; signal?: Signal } = {}): Promise<Destination> {
  const onProgress = o.onProgress || (() => {});
  const brief = briefFor(a);
  const start = toHm(a.startAt);

  let categories: Category[];
  let items: Item[];
  let route: { id: string; start: string; end: string; note: string }[];
  let title = "",
    intro = "",
    summary = "",
    tips: string[] = [],
    sources: { title: string; url: string }[] = [];

  if (!key) {
    // Demo mode: a few sample places, ordered by distance from here.
    onProgress({ status: "演示模式：载入示例数据…" });
    const d: any = demoRecommendations();
    categories = d.categories.map((c: any, i: number) => ({ ...c, color: PALETTE[i % PALETTE.length] }));
    items = (d.items as Item[]).slice(0, 7);
    let t = a.startAt.getHours() + a.startAt.getMinutes() / 60 + 0.25;
    route = items.slice(0, 3).map((x) => {
      const s = t;
      t += Math.min(1.25, x.durationHours) + 0.25;
      return { id: x.id, start: hm(s), end: hm(s + Math.min(1.25, x.durationHours)), note: "" };
    });
    title = "示例路线";
    intro = "演示模式：这是示例数据。配置 AI 密钥后，会根据你的位置、时间和天气联网推荐。";
    summary = "按距离由近到远走一圈。";
  } else {
    const ctx = context(a);
    onProgress({ status: "正在查附近现在开着、口碑好的地方…" });
    const r = await research({
      key,
      system: `你是熟悉当地的玩乐向导，擅长根据此时此地给出马上能出发的安排。用中文写要点笔记。`,
      prompt: `${ctx}

请联网查找用户附近、在上述时间段内**正在营业/开放**的好去处，覆盖用户想做的事（每类找 2–4 个候选），以及今天在附近举办的活动、市集、展览、演出。
- 距离要求：${MOVE[a.info.move]}，从用户当前位置出发都能方便到达。
- 核实今天（周${WD[a.startAt.getDay()]}）的营业时间，在结束时间前会关门的不要；注意天气（下雨下雪多选室内，天黑后注意灯光/夜景类）。
- 口碑来源重点参考小红书${brief.country === "中国" ? "、大众点评、美团" : "、Google 评价、Tripadvisor"}；写明口碑要点、人均消费（当地货币）和避雷点。
- 每条写上：名称（附当地语言原名）、地址、营业时间、大概步行/车程，找到官网或订位页面就原样写出链接（不要编造）。`,
      maxSearches: 6,
      onSearch: (q) => onProgress({ search: q }),
      signal: o.signal,
    });
    sources = r.sources;
    const knownHosts = new Set([...sources.map((s) => hostOf(s.url)), ...(r.notes.match(/https?:\/\/[^\s)）"'，。]+/g) || []).map(hostOf)].filter(Boolean));

    onProgress({ status: "正在排路线…" });
    const out = await structured<any>({
      key,
      system: "你根据研究笔记，为用户排一条马上出发的短行程。所有文字用简体中文。只用笔记里有依据的地方。",
      messages: [
        {
          role: "user",
          content: `${ctx}

研究笔记：
${r.notes.slice(0, 50000)}

请输出：
- items：6–9 个地方（id 用 r1、r2…），字段要求同旅行推荐：name 中文名、localName 当地原名、why 一句理由（带口碑要点）、details（what/how/when/cost/transport/tips）、durationHours、timeOfDay、availableFrom/availableTo（一般留空）、closedWeekdays、booking、costPerPerson（当地货币数字，餐厅填人均，不能为 0）、priceText（如“人均 25–40 加元”）、website/bookingUrl（只能用笔记里出现过的链接，否则空字符串）、area、isDayTrip=false、travelHoursFromCenter=0、searchQuery（地图搜索用的精确名称+城市）、approxLat/approxLng、address。
- route：从中挑 3–5 个，按顺路的顺序排成一条线，start/end 用 HH:MM，第一个从 ${start} 之后开始（留出从当前位置过去的时间），全部在结束时间前完成，相邻两站之间留出路上时间；note 是一句实用提示（点什么、看什么、注意什么）。没进 route 的 items 作为备选，类型要和 route 里的不同，方便用户替换。
- categories：2–4 个类别（id 英文短词），每个 item 的 category 必须是其中之一。
- title：8 字以内的路线名；intro：一句话介绍；summary：一两句总评（时间是否宽裕、天气提醒）；tips：2–4 条实用建议。`,
        },
      ],
      schema: nowSchema,
      maxTokens: 16000,
      signal: o.signal,
      onText: (c) => onProgress({ chars: c }),
    });
    const raw = (Array.isArray(out.items) ? out.items : []).filter((x: any) => x?.name);
    if (!raw.length) throw new Error("没找到合适的地方，换个要求再试一次。");
    onProgress({ status: brief.country === "中国" ? "正在用高德定位…" : "正在用 Google 地图定位…" });
    const maxKm = a.info.move === "drive" ? 40 : a.info.move === "transit" ? 20 : 6;
    const loc = await locateItems(raw, brief, { center: { lat: a.here.lat, lng: a.here.lng }, knownHosts, onProgress, maxKm });
    items = loc.items;
    // locateItems prefixes ids; map the AI's route ids onto them.
    const idMap = new Map(raw.map((x: any, i: number) => [String(x.id), items.find((it) => it.id.endsWith("-" + x.id))?.id]));
    route = (Array.isArray(out.route) ? out.route : [])
      .map((s: any) => ({ id: idMap.get(String(s.id)) || "", start: String(s.start || ""), end: String(s.end || ""), note: String(s.note || "") }))
      .filter((s: any) => s.id);
    if (!route.length) route = items.slice(0, 3).map((x) => ({ id: x.id, start: "", end: "", note: "" }));
    const ids = new Set(items.map((x) => x.category));
    categories = (Array.isArray(out.categories) ? out.categories : []).filter((c: any) => ids.has(c.id)).map((c: any, i: number) => ({ id: c.id, name: c.name, color: PALETTE[i % PALETTE.length] }));
    items.forEach((x) => {
      if (!categories.some((c) => c.id === x.category)) {
        if (!categories.some((c) => c.id === "other")) categories.push({ id: "other", name: "其他", color: PALETTE[categories.length % PALETTE.length] });
        x.category = "other";
      }
    });
    title = String(out.title || "");
    intro = String(out.intro || "");
    summary = String(out.summary || "");
    tips = Array.isArray(out.tips) ? out.tips.map(String) : [];
  }

  // Order alternatives by distance from here.
  items.sort((x, y) => (route.some((r) => r.id === x.id) ? 0 : 1) - (route.some((r) => r.id === y.id) ? 0 : 1) || km(a.here, x) - km(a.here, y));
  const day = ymd(a.startAt);
  const plan: Plan = {
    verdict: "刚刚好",
    summary,
    days: [{ date: day, title: title || "现在出发", overnight: "", items: route }],
    unplaced: [],
    warnings: [],
    tips,
    createdAt: Date.now(),
  };
  const base = { name: "你的位置", lat: a.here.lat, lng: a.here.lng, address: a.here.name };
  const mode = a.info.move === "drive" ? "drive" : "transit";
  onProgress({ status: "正在计算真实路线…" });
  const routes = await planRoutes(plan, items, base, mode, false, brief, true).catch(() => ({}));
  return {
    id: uid(),
    kind: "now",
    now: a.info,
    title: `${a.here.name.split("，")[0] || "附近"} · ${title || "现在去哪玩"}`,
    brief,
    intro,
    categories,
    items,
    sources,
    chat: [],
    selection: { ids: route.map((r) => r.id), start: day, end: day, pace: "mid", mode, extra: a.info.extra, base, optimize: false, noReturn: true },
    plan,
    routes,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

/** Replace one stop with an alternative, keeping its time slot, then recompute routes. */
export async function swapStop(d: Destination, fromId: string, toId: string): Promise<Destination> {
  if (!d.plan) return d;
  const days = d.plan.days.map((day) => ({ ...day, items: day.items.map((x) => (x.id === fromId ? { ...x, id: toId, note: "" } : x)) }));
  const plan = { ...d.plan, days };
  const ids = d.selection.ids.map((x) => (x === fromId ? toId : x));
  const routes = await planRoutes(plan, d.items, d.selection.base, d.selection.mode, false, d.brief, true).catch(() => d.routes);
  return { ...d, plan, routes, selection: { ...d.selection, ids }, updatedAt: Date.now() };
}
