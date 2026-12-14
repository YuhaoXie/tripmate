// The AI workflows, run directly on the phone: follow-up questions, recommendations, and the itinerary.
// Ported from the website's API routes (app/api/chat, recommend, plan).
import { research, structured, type Signal } from "./ai";
import { demoChat, demoPlan, demoRecommendations } from "./demo";
import { km } from "./geo";
import { isMainland, searchPlace, type PlaceHit } from "./places";
import { dayRoute } from "./routes";
import { chatSchema, planSchema, recommendSchema } from "./schemas";
import { dayPoints } from "./timeline";
import type { Base, Brief, ChatMessage, ChatTurnResult, Category, DayRoute, Item, Plan } from "./types";
import { ymd } from "./util";

const today = () => ymd(new Date());
const WD = "日一二三四五六";
const PALETTE = ["#1f6feb", "#d1242f", "#8250df", "#0f8a7e", "#e36209", "#7d4e24", "#bf3989", "#2f6b3a", "#9a6700", "#57606a"];

export type Progress = (e: { status?: string; search?: string; chars?: number }) => void;

// ---------------------------------------------------------------- chat
export async function chatTurn(key: string, messages: ChatMessage[], signal?: Signal): Promise<ChatTurnResult> {
  const turns = messages.filter((m) => m.role === "user").length;
  if (!key) return demoChat(turns);
  const system = `你是一位旅行规划助手。用户想知道某个地方有什么好玩的。你要用尽量少的追问，弄清推荐范围，然后整理出旅行简报（brief）。
需要弄清的信息：目的地（具体到城市或地区）、从哪里出发（出发城市，用来查机票火车；如果用户已经在当地就留空）、怎么去（飞机、火车/高铁、自驾、大巴）、具体日期（几号到几号）、几个人以及关系、兴趣偏好、节奏（轻松/适中/紧凑）、预算、当地怎么出行（公共交通还是自驾）、大概住在哪一带。
出发城市、怎么去、具体日期这三项用来自动查机票火车和排日程，用户没说的话第一轮就要问（用户已经在当地的除外）。
规则：
- 每轮最多问 3 个最关键的问题；总共最多问 2 轮。用户已经说过的不要再问。
- 如果用户第一句话已经足够明确，或者已经问过一轮，就直接 ready=true，questions 为空。
- 每个问题给 3–5 个简短选项（用户也可以自己输入）；allowMultiple 表示可以多选。
- reply：一两句自然、友好的中文。
- brief 每次都要填你目前最好的推测：country 用中文国名（中国大陆写“中国”）；centerLat/centerLng 是目的地中心坐标；日期用 YYYY-MM-DD，不知道就填空字符串；interests 是中文短词；currency 是当地货币代码（如 JPY、CNY）；origin 是出发城市（中文，未知或已在当地填空字符串）；adults 是出行人数（不知道填 2）；getThere 是怎么去目的地，只能填“飞机”“火车”“自驾”“大巴”之一（高铁算火车；没说或已在当地填空字符串）；transport 是到了以后当地怎么出行。
- 如果用户说的地方很模糊（比如“日本”），先问具体想去哪个城市或地区。
今天的日期是 ${today()}。`;
  const out = await structured<ChatTurnResult>({
    key,
    system,
    messages: messages.slice(-12).map((m) => ({ role: m.role, content: m.content || "（空）" })),
    schema: chatSchema,
    maxTokens: 3000,
    signal,
  });
  if (turns >= 3) out.ready = true;
  if (out.ready) out.questions = [];
  out.questions = Array.isArray(out.questions) ? out.questions : [];
  return out;
}

// ---------------------------------------------------------------- recommendations
type Part = "sights" | "food" | "mixed";

function briefText(b: Brief) {
  return [
    `目的地：${b.destination}（${b.country}）`,
    `日期：${b.startDate || "未定"} 至 ${b.endDate || "未定"}`,
    `同行：${b.travelers}`,
    `兴趣：${(b.interests || []).join("、") || "不限"}`,
    `节奏：${b.pace}；预算：${b.budget}；交通：${b.transport}；住在：${b.stayArea || "未定"}`,
    `其他：${b.notes || "无"}`,
  ].join("\n");
}

function researchPrompt(part: Part, b: Brief, focus: string, exclude: string[], now: string) {
  const when = b.startDate ? `${b.startDate} 至 ${b.endDate || b.startDate}` : `今天（${now}）之后的几周`;
  const year = now.slice(0, 4);
  const cn = isMainland(b);
  const reviewSites = cn
    ? `小红书（最重要）、大众点评、美团、携程、马蜂窝`
    : `小红书（最重要）、Tripadvisor、Google 评价、携程/Trip.com、马蜂窝，以及当地语言的最新榜单`;
  const common = `
时效要求（很重要）：
- 今天是 ${now}。只推荐在 ${when} 期间还开放或还会举办的东西；已经结束的活动、展览、节庆一律不要写。
- 优先采用最近 12 个月内的信息；核实每个地方现在是否仍在营业（关注“已停业”“永久关闭”“搬迁”）。
口碑来源（很重要）：
- 重点参考 ${reviewSites}。搜索时多用这样的关键词：“${b.destination} 小红书 攻略 ${year}”“${b.destination} 小红书 必吃”“${b.destination} 小红书 避雷”${cn ? `“${b.destination} 大众点评 必吃榜”` : `“${b.destination} Tripadvisor”`}。
- 在笔记里写明每个地方在小红书${cn ? "、大众点评" : "、Tripadvisor"}上的口碑（评分、常见夸赞、常见吐槽/避雷点）。
- 每条写上：名称（附当地语言原名）、地址、一句理由；找到官网或订票页面时原样写出链接，格式为“官网：URL”“订票：URL”（不要编造链接）。
${exclude.length ? `- 以下已经推荐过，不要重复：${exclude.slice(0, 100).join("、")}` : ""}`;
  if (part === "food")
    return `${briefText(b)}

请联网查找这次旅行值得去的吃喝：当地特色菜和必吃美食、口碑好的餐厅（不同价位）、咖啡馆、甜品面包、酒吧或夜宵、市场。至少找 25 家。
价格要求：每家都要查到“人均消费”（当地货币，写成区间，比如 人均 80–120 元），注明是午餐还是晚餐；查不到就根据菜单估算并注明“估算”。不要写“免费”或“很便宜”这种模糊说法。
${common}`;
  if (part === "sights")
    return `${briefText(b)}

请联网查找这次旅行值得推荐的地方和活动（不含餐厅咖啡馆），至少 35 个，覆盖：
1. 旅行日期内的当季活动、节庆、特展、演出、体育赛事（写明具体日期）；
2. 经典景点，以及小众但口碑好的去处；
3. 适合的体验活动（课程、户外、运动、市集等）；
4. 晚上可以做的事；
5. 3 小时车程内的一日游（如果适合）。
同时核实开放日期和时间、门票价格（写具体金额）、是否需要预约。
${common}`;
  return `${briefText(b)}

请联网查找这次旅行值得推荐的地方和活动${focus ? `，这次重点找：${focus}` : ""}。核实营业状态、开放时间、价格（写具体金额）、是否需要预约。
${common}`;
}

function structurePrompt(part: Part, b: Brief, notes: string, n: number, exclude: string[]) {
  const scope = part === "food" ? "只整理餐厅、咖啡馆、甜品、酒吧、市场等吃喝类" : part === "sights" ? "只整理景点、活动、体验、一日游（不要餐厅咖啡馆）" : "整理笔记里的推荐";
  return `${briefText(b)}

研究笔记：
${notes.slice(0, 70000)}

请${scope}，整理出约 ${n} 个推荐（不要重复${exclude.length ? "，也不要包含：" + exclude.slice(0, 100).join("、") : ""}；已经结束的活动不要放进来）：
- categories：${part === "food" ? "2–4" : "4–7"} 个类别，id 用英文短词${part === "food" ? "（以 food_ 开头）" : ""}；每个 item 的 category 必须是其中一个 id。
- id 用 r1、r2… 依次编号。
- name：中文名，localName：当地语言原名。
- why：一句话说明为什么值得去，带上小红书等平台的口碑要点（如“小红书上很多人推荐它的…”）。
- details：what 是什么；how 怎么玩/点什么；when 最佳时间、营业或开放时间、活动日期；cost 费用说明；transport 怎么去；tips 小贴士和避雷点（需提前确认的写在这里）。每项 1–3 句。
- durationHours：建议停留小时数（一日游含当地游玩时间，不含往返车程）。
- timeOfDay：morning/daytime/evening/lunch/dinner/anytime。
- availableFrom/availableTo：只在有明确开放期（节庆、特展、季节性活动、演出）时填 YYYY-MM-DD，否则空字符串。
- closedWeekdays：每周固定休息日（0=周日…6=周六），没有就空数组。
- booking：需要预约/买票就写怎么约，不需要就空字符串。
- costPerPerson：每人大约花费（当地货币 ${b.currency || ""}，数字）。${part === "food" ? "餐厅必须填人均一餐的花费（取区间中值），绝不能填 0。" : "免费景点填 0；收费的填门票价格。"}
- priceText：给人看的价格，${part === "food" ? "如“人均 80–120 元（晚餐）”" : "如“门票 60 元”“免费”"}；查不到写“价格未知”。
- website：官网链接；bookingUrl：订票/订位链接。只能使用研究笔记里原样出现过的链接，没有就填空字符串，绝不能自己编。
- area：所在区域；isDayTrip：是否离市中心远、需要专门安排一天；travelHoursFromCenter：从市中心单程小时数（市区内填 0）。
- searchQuery：在地图里搜索用的精确名称+城市${isMainland(b) ? "（用中文）" : "（用当地语言或英文）"}。
- approxLat/approxLng：大致坐标；address：地址。
- intro：两三句话的总体介绍。`;
}

export const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export interface RecResult {
  intro: string;
  categories: Category[];
  items: Item[];
  sources: { title: string; url: string }[];
  notes: string;
}

export async function recommend(
  key: string,
  brief: Brief,
  opts: { exclude?: string[]; focus?: string; count?: number; onProgress?: Progress; signal?: Signal } = {},
): Promise<RecResult> {
  const { exclude = [], focus = "", count = 50, onProgress = () => {}, signal } = opts;
  if (!key) {
    onProgress({ status: "演示模式：载入示例数据…" });
    await new Promise((r) => setTimeout(r, 500));
    const d = demoRecommendations();
    return { ...(d as any), categories: d.categories.map((c: any, i: number) => ({ ...c, color: PALETTE[i % PALETTE.length] })), notes: "" };
  }
  const n = Math.max(8, Math.min(60, count));
  const now = today();
  const mainland = isMainland(brief);
  const parts: { part: Part; n: number }[] =
    focus || n < 25 ? [{ part: "mixed", n }] : [{ part: "sights", n: Math.round(n * 0.6) }, { part: "food", n: n - Math.round(n * 0.6) }];

  onProgress({ status: "正在联网查找最新信息（小红书、" + (mainland ? "大众点评" : "Tripadvisor") + " 等口碑）…" });
  const researched = await Promise.all(
    parts.map((p) =>
      research({
        key,
        system: `你是资深的当地旅行研究员，熟悉中文旅行社区（小红书等）和当地最新资讯。今天是 ${now}。用中文写要点笔记。`,
        prompt: researchPrompt(p.part, brief, focus, exclude, now),
        maxSearches: p.part === "mixed" ? 8 : 10,
        onSearch: (q) => onProgress({ search: q }),
        signal,
      }),
    ),
  );
  const sources = researched.flatMap((r) => r.sources).filter((s, i, a) => a.findIndex((x) => x.url === s.url) === i).slice(0, 40);
  const allNotes = researched.map((r) => r.notes).join("\n");
  const knownHosts = new Set([...sources.map((s) => hostOf(s.url)), ...(allNotes.match(/https?:\/\/[^\s)）"'，。]+/g) || []).map(hostOf)].filter(Boolean));

  onProgress({ status: "正在整理成推荐清单…" });
  const written = parts.map(() => 0);
  const recs = await Promise.all(
    parts.map((p, i) =>
      structured<{ intro: string; categories: { id: string; name: string }[]; items: any[] }>({
        key,
        system: "你把旅行研究笔记整理成结构化的推荐清单。所有文字用简体中文。只使用笔记里有依据的信息；不确定的营业信息要在 tips 里提醒用户出发前确认。",
        messages: [{ role: "user", content: structurePrompt(p.part, brief, researched[i].notes, p.n, exclude) }],
        schema: recommendSchema,
        maxTokens: 48000,
        signal,
        onText: (c) => {
          written[i] = c;
          onProgress({ chars: written.reduce((a, b) => a + b, 0) });
        },
      }).catch((e) => {
        if (parts.length > 1) return { intro: "", categories: [], items: [] };
        throw e;
      }),
    ),
  );

  const categories: { id: string; name: string }[] = [];
  const raw: any[] = [];
  recs.forEach((rec, i) => {
    const remap: Record<string, string> = {};
    (Array.isArray(rec.categories) ? rec.categories : []).forEach((c) => {
      if (!c?.id) return;
      let id = String(c.id);
      if (categories.some((x) => x.id === id && x.name !== c.name)) id = `${id}${i}`;
      remap[c.id] = id;
      if (!categories.some((x) => x.id === id)) categories.push({ id, name: c.name || id });
    });
    (Array.isArray(rec.items) ? rec.items : [])
      .filter((x) => x && x.name)
      .forEach((x) => raw.push({ ...x, id: `${parts[i].part[0]}${x.id}`, category: remap[x.category] || x.category, _food: parts[i].part === "food" || /^food/.test(String(x.category)) }));
  });
  if (!raw.length) throw new Error("AI 没有返回推荐，请再试一次。");
  const intro = recs.map((r) => r.intro).filter(Boolean)[0] || "";

  const from = brief.startDate || now;
  const seen = new Set<string>(exclude);
  const live = raw.filter((x) => {
    const k = String(x.name).trim();
    if (seen.has(k)) return false;
    seen.add(k);
    if (x.availableTo && /^\d{4}-\d{2}-\d{2}$/.test(x.availableTo) && x.availableTo < from) return false;
    if (brief.endDate && x.availableFrom && /^\d{4}-\d{2}-\d{2}$/.test(x.availableFrom) && x.availableFrom > brief.endDate) return false;
    return true;
  });
  const dropped = raw.length - live.length;

  onProgress({ status: mainland ? "正在用高德地图定位并读取评分…" : "正在用 Google 地图定位并读取评分…" });
  const { items, closed } = await locateItems(live.slice(0, 60), brief, { center: { lat: brief.centerLat, lng: brief.centerLng }, knownHosts, onProgress });

  const catIds = new Set(categories.map((c) => c.id));
  const cats: Category[] = categories.filter((c) => items.some((x) => x.category === c.id)).map((c, i) => ({ ...c, color: PALETTE[i % PALETTE.length] }));
  if (items.some((x) => !catIds.has(x.category))) cats.push({ id: "other", name: "其他", color: PALETTE[cats.length % PALETTE.length] });
  items.forEach((x) => {
    if (!catIds.has(x.category)) x.category = "other";
  });
  const notes = [dropped ? `已过滤 ${dropped} 个已结束或不在行程日期内的活动` : "", closed ? `${closed} 个已永久停业的地方` : ""].filter(Boolean).join("，");
  return { intro, categories: cats, items, sources, notes };
}

/** Pin AI-suggested places with Google / 高德 and turn them into Items (rating, price, website...). */
export async function locateItems(
  list: any[],
  brief: Brief,
  o: { center: { lat: number; lng: number }; knownHosts: Set<string>; onProgress?: Progress; maxKm?: number },
): Promise<{ items: Item[]; closed: number }> {
  const mainland = isMainland(brief);
  const center = o.center;
  const knownHosts = o.knownHosts;
  const onProgress = o.onProgress || (() => {});
  const prefix = Date.now().toString(36);
  const items: Item[] = [];
  let closed = 0;
  const batch = mainland ? 3 : 8; // AMap's free tier allows only a few requests per second
  for (let i = 0; i < list.length; i += batch) {
    const chunk = list.slice(i, i + batch);
    const hits: (PlaceHit | null)[] = await Promise.all(
      chunk.map((x) =>
        searchPlace(x.searchQuery || `${x.localName || x.name} ${brief.destination}`, {
          mainland,
          city: brief.destination,
          bias: { lat: Number(x.approxLat) || center.lat, lng: Number(x.approxLng) || center.lng },
        }),
      ),
    );
    chunk.forEach((x, j) => {
      const h = hits[j];
      const approx = { lat: Number(x.approxLat), lng: Number(x.approxLng) };
      const trust = !!h && (!approx.lat || km(approx, h) < (x.isDayTrip ? 150 : 60)) && (!o.maxKm || km(center, h) < o.maxKm);
      if (trust && h!.status === "CLOSED_PERMANENTLY") {
        closed++;
        return;
      }
      const isFood = !!x._food;
      let cost = Number(x.costPerPerson) || 0;
      if (!cost && x.priceText) {
        const nums = String(x.priceText).replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(\.\d+)?/g)?.map(Number) || [];
        if (nums.length) cost = Math.round((nums[0] + nums[Math.min(1, nums.length - 1)]) / 2);
      }
      if (isFood && !cost && trust && h!.priceMid) cost = h!.priceMid;
      const okUrl = (u: unknown) => (typeof u === "string" && /^https?:\/\//.test(u) && knownHosts.has(hostOf(u)) ? u : "");
      items.push({
        id: `${prefix}-${x.id}`,
        name: String(x.name),
        localName: x.localName || "",
        category: x.category,
        why: x.why || "",
        details: { what: "", how: "", when: "", cost: "", transport: "", tips: "", ...(x.details || {}) },
        durationHours: Math.max(0.25, Math.min(12, Number(x.durationHours) || (isFood ? 1.25 : 1.5))),
        timeOfDay: ["morning", "daytime", "evening", "lunch", "dinner", "anytime"].includes(x.timeOfDay) ? x.timeOfDay : "anytime",
        availableFrom: x.availableFrom || "",
        availableTo: x.availableTo || "",
        closedWeekdays: (Array.isArray(x.closedWeekdays) ? x.closedWeekdays : []).filter((w: number) => w >= 0 && w <= 6),
        booking: x.booking || "",
        costPerPerson: cost,
        area: x.area || "",
        isDayTrip: !!x.isDayTrip,
        travelHoursFromCenter: Number(x.travelHoursFromCenter) || 0,
        searchQuery: x.searchQuery || "",
        lat: trust ? h!.lat : approx.lat || center.lat,
        lng: trust ? h!.lng : approx.lng || center.lng,
        address: trust ? h!.address : x.address || "",
        located: trust ? "google" : "ai",
        placeId: trust ? h!.placeId : undefined,
        mapsUrl: trust ? h!.mapsUrl : undefined,
        rating: trust ? h!.rating : undefined,
        ratingCount: trust ? h!.ratingCount : undefined,
        ratingSource: trust ? h!.source : undefined,
        googlePrice: trust ? h!.price : undefined,
        status: trust ? h!.status : undefined,
        cityCode: trust ? h!.cityCode : undefined,
        photo: trust ? h!.photo : undefined,
        priceText: x.priceText && x.priceText !== "价格未知" ? String(x.priceText) : "",
        isFood,
        website: (trust && h!.website) || okUrl(x.website),
        bookingUrl: okUrl(x.bookingUrl),
      });
    });
    onProgress({ status: `正在定位：${Math.min(i + batch, list.length)}/${list.length}` });
  }

  return { items, closed };
}

// ---------------------------------------------------------------- itinerary
export async function makePlan(
  key: string,
  o: { brief: Brief; items: Item[]; dates: string[]; pace: "easy" | "mid" | "fast"; mode: "transit" | "drive"; base: Base | null; extra: string; onProgress?: Progress; signal?: Signal },
): Promise<Plan> {
  const cap = { easy: 6, mid: 8, fast: 10.5 }[o.pace] ?? 8;
  if (!key) return demoPlan(o.items, o.dates, cap);
  o.onProgress?.({ status: "AI 正在分析位置、开放时间和节奏…" });
  const list = o.items.map((x) => ({
    id: x.id,
    名称: x.name,
    类别: x.category,
    坐标: [Number(x.lat.toFixed(5)), Number(x.lng.toFixed(5))],
    区域: x.area,
    建议停留小时: x.durationHours,
    适合时段: x.timeOfDay,
    开放期: x.availableFrom || x.availableTo ? `${x.availableFrom || "…"} 至 ${x.availableTo || "…"}` : "不限",
    每周休息: x.closedWeekdays.length ? x.closedWeekdays.map((w) => "周" + WD[w]).join("") : "无",
    营业与时间: x.details.when,
    预约: x.booking || "无",
    一日游: x.isDayTrip ? `是，单程约 ${x.travelHoursFromCenter} 小时` : "否",
  }));
  const b = o.brief;
  const plan = await structured<Omit<Plan, "createdAt">>({
    key,
    system: "你是经验丰富的行程规划师，擅长把景点按地理位置和开放时间排成顺路、不累的日程。所有文字用简体中文。",
    messages: [
      {
        role: "user",
        content: `目的地：${b.destination}（${b.country}）。同行：${b.travelers}。
可用日期：${o.dates.map((d) => `${d}（周${WD[new Date(d + "T12:00:00").getDay()]}）`).join("、")}
住处：${o.base ? `${o.base.name}，坐标 ${o.base.lat.toFixed(5)},${o.base.lng.toFixed(5)}` : "市中心（未指定）"}
交通方式：${o.mode === "drive" ? "自驾" : "公共交通 + 步行（一日游可包车或租车）"}
节奏：每天“活动+路上”大约不超过 ${cap} 小时；整天的一日游可以放宽到 ${cap + 2} 小时。
额外要求：${o.extra?.trim() || "无"}

想去的地方（JSON）：
${JSON.stringify(list)}

规则：
1. 每项只能排在开放期内、且不是它的每周休息日；放不下的写进 unplaced 并说明原因。
2. 同一天的地点按地理位置串成顺路的一条线，避免来回折返；距离远的一日游单独一天，必要时过夜（overnight 写过夜地点，过夜的两天必须连续）。
3. 晚上类活动放傍晚以后；午餐约 12 点，晚餐约 18 点以后；室内外穿插；考虑当季日照与天气。
4. start/end 用 24 小时制 HH:MM，前后两项之间留出合理的路上时间。
5. 根据每天总量和节奏判断 verdict（很轻松/刚刚好/有点赶/太满了），summary 用一两句话总评；warnings 写冲突和风险，tips 写实用建议（如提前预约）。
6. days 只列有安排的日期，title 是 10 字以内的当天主题，note 是一句实用提示。`,
      },
    ],
    schema: planSchema,
    maxTokens: 16000,
    signal: o.signal,
    onText: (c) => o.onProgress?.({ chars: c }),
  });
  const arr = (v: any) => (Array.isArray(v) ? v : []);
  return {
    verdict: ["很轻松", "刚刚好", "有点赶", "太满了"].includes(plan.verdict) ? plan.verdict : "刚刚好",
    summary: plan.summary || "",
    days: arr(plan.days)
      .map((d: any) => ({ date: String(d.date || ""), title: d.title || "", overnight: d.overnight || "", items: arr(d.items).filter((x: any) => x && x.id) }))
      .filter((d: any) => o.dates.includes(d.date))
      .sort((a: any, c: any) => a.date.localeCompare(c.date)),
    unplaced: arr(plan.unplaced),
    warnings: arr(plan.warnings),
    tips: arr(plan.tips),
    createdAt: Date.now(),
  } as Plan;
}

export async function planRoutes(plan: Plan, items: Item[], base: Base | null, mode: "transit" | "drive", optimize: boolean, brief: Brief, noReturn = false): Promise<Record<string, DayRoute>> {
  const byId = Object.fromEntries(items.map((x) => [x.id, x]));
  const days = dayPoints(plan, byId, base, noReturn).filter((p) => p.points.length > 1);
  const mainland = isMainland(brief);
  const out: Record<string, DayRoute> = {};
  for (const d of days) {
    const pts = d.points.map((p: any) => ({ ...p, cityCode: byId[p.id]?.cityCode }));
    out[d.date] = await dayRoute(d.date, pts, mode, optimize, mainland);
  }
  return out;
}
