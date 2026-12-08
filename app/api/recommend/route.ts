import { demoRecommendations } from "@/lib/demo";
import { km } from "@/lib/geo";
import { searchPlace, type PlaceHit } from "@/lib/google";
import { recommendSchema } from "@/lib/schemas";
import { hasGoogle, research, resolveKey, sse, structured, today } from "@/lib/server";
import type { Brief, Item } from "@/lib/types";

export const maxDuration = 300;

const PALETTE = ["#1f6feb", "#d1242f", "#8250df", "#0f8a7e", "#e36209", "#7d4e24", "#bf3989", "#2f6b3a", "#9a6700", "#57606a"];

type Part = "sights" | "food" | "mixed";
interface Raw {
  intro: string;
  categories: { id: string; name: string }[];
  items: any[];
}

function briefText(b: Brief) {
  return [
    `目的地：${b.destination}（${b.country}）`,
    `日期：${b.startDate || "未定"} 至 ${b.endDate || "未定"}`,
    `同行：${b.travelers}`,
    `兴趣：${b.interests.join("、") || "不限"}`,
    `节奏：${b.pace}；预算：${b.budget}；交通：${b.transport}；住在：${b.stayArea || "未定"}`,
    `其他：${b.notes || "无"}`,
  ].join("\n");
}

/** What each research pass should look for. Two passes run in parallel for a full set (sights + food). */
function researchPrompt(part: Part, b: Brief, focus: string, exclude: string[], now: string) {
  const when = b.startDate ? `${b.startDate} 至 ${b.endDate || b.startDate}` : `今天（${now}）之后的几周`;
  const year = now.slice(0, 4);
  const common = `
时效要求（很重要）：
- 今天是 ${now}。只推荐在 ${when} 期间还开放或还会举办的东西；已经结束的活动、展览、节庆（比如日期在今天之前的）一律不要写。
- 优先采用最近 12 个月内的信息；对每个地方核实现在是否仍在营业（关注“已停业”“永久关闭”“搬迁”）。
- 请同时参考中文社区的口碑：搜索时加上“小红书”“攻略”“${year}”等词（例如“${b.destination} 小红书 攻略 ${year}”“${b.destination} 必吃 小红书”），也搜当地语言或英文的最新榜单和活动日历（例如“${b.destination} events ${when.slice(0, 7)}”）。在笔记里注明哪些地方在小红书等中文平台口碑好。
- 每条写上：名称（附当地语言原名）、地址、一句理由；找到官网或订票页面时，原样写出链接，格式为“官网：URL”“订票：URL”（不要编造链接）。
${exclude.length ? `- 以下已经推荐过，不要重复：${exclude.slice(0, 100).join("、")}` : ""}`;
  if (part === "food")
    return `${briefText(b)}

请联网查找这次旅行值得去的吃喝：当地特色菜和必吃美食、口碑好的餐厅（不同价位）、咖啡馆、甜品面包、酒吧或夜宵、市场。至少找 25 家。
价格要求：每家都要查到“人均消费”（当地货币，写成区间，比如 人均 25–40 加元），注明是午餐还是晚餐的价格；查不到就根据菜单价格估算并注明“估算”。不要写“免费”或“很便宜”这种模糊说法。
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
- name：中文名（如果有常用中文译名），localName：当地语言原名。
- why：一句话说明为什么值得去（如果中文社区口碑好可以提一句）。
- details：what 是什么；how 怎么玩/点什么；when 最佳时间、营业或开放时间、活动日期；cost 费用说明；transport 怎么去；tips 小贴士（需提前确认的写在这里）。每项 1–3 句。
- durationHours：建议停留小时数（一日游包含当地游玩时间，不含往返车程）。
- timeOfDay：morning/daytime/evening/lunch/dinner/anytime。
- availableFrom/availableTo：只在有明确开放期（节庆、特展、季节性活动、演出）时填 YYYY-MM-DD，否则空字符串。
- closedWeekdays：每周固定休息日（0=周日…6=周六），没有就空数组。
- booking：需要预约/买票就写怎么约，不需要就空字符串。
- costPerPerson：每人大约花费（当地货币 ${b.currency || ""}，数字）。${part === "food" ? "餐厅必须填人均一餐的花费（取区间中值），绝不能填 0。" : "免费景点填 0；收费的填门票价格。"}
- priceText：给人看的价格，${part === "food" ? "如“人均 25–40 加元（晚餐）”" : "如“门票 25 加元”“免费”"}；查不到写“价格未知”。
- website：官网链接；bookingUrl：订票/订位链接。只能使用研究笔记里原样出现过的链接，没有就填空字符串，绝不能自己编。
- area：所在区域/街区；isDayTrip：是否离市中心较远需要专门安排一天；travelHoursFromCenter：从市中心单程交通小时数（市区内填 0）。
- searchQuery：用于在 Google 地图搜索的精确名称+城市（用当地语言或英文）。
- approxLat/approxLng：你所知的大致坐标；address：地址。
- intro：两三句话的总体介绍。`;
}

const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

export async function POST(req: Request) {
  const k = resolveKey(req);
  if (k instanceof Response) return k;
  const { brief, exclude = [], focus = "", count = 50 } = (await req.json()) as {
    brief: Brief;
    exclude?: string[];
    focus?: string;
    count?: number;
  };
  const n = Math.max(8, Math.min(60, count));
  const now = today();

  return sse(async (send) => {
    if (k.mode === "demo") {
      send({ type: "status", text: "演示模式：载入示例数据…" });
      await new Promise((r) => setTimeout(r, 600));
      const d = demoRecommendations();
      send({ type: "done", ...d, categories: d.categories.map((c, i) => ({ ...c, color: PALETTE[i % PALETTE.length] })) });
      return;
    }

    // A full set is researched and written as two parallel passes (sights + food),
    // which gives ~50 items within the time limit; "补充推荐" (focus or small count) uses one mixed pass.
    const parts: { part: Part; n: number }[] =
      focus || n < 25 ? [{ part: "mixed", n }] : [{ part: "sights", n: Math.round(n * 0.6) }, { part: "food", n: n - Math.round(n * 0.6) }];

    // 1) research with live web search
    send({ type: "status", text: "正在联网查找最新信息（包括小红书等中文口碑）…" });
    const written = parts.map(() => 0);
    const researched = await Promise.all(
      parts.map((p) =>
        research({
          apiKey: k.key,
          system: `你是资深的当地旅行研究员，熟悉中文旅行社区（小红书等）和当地最新资讯。今天是 ${now}。用中文写要点笔记。`,
          prompt: researchPrompt(p.part, brief, focus, exclude, now),
          maxSearches: p.part === "mixed" ? 8 : 10,
          onSearch: (q) => send({ type: "search", query: q }),
        }),
      ),
    );
    const sources = researched.flatMap((r) => r.sources).filter((s, i, a) => a.findIndex((x) => x.url === s.url) === i).slice(0, 40);
    const allNotes = researched.map((r) => r.notes).join("\n");
    const knownHosts = new Set([...sources.map((s) => hostOf(s.url)), ...(allNotes.match(/https?:\/\/[^\s)）"'，。]+/g) || []).map(hostOf)].filter(Boolean));

    // 2) turn notes into structured recommendations
    send({ type: "status", text: "正在整理成推荐清单…" });
    const recs = await Promise.all(
      parts.map((p, i) =>
        structured<Raw>({
          apiKey: k.key,
          system: "你把旅行研究笔记整理成结构化的推荐清单。所有文字用简体中文。只使用笔记里有依据的信息；不确定的营业信息要在 tips 里提醒用户出发前确认。",
          messages: [{ role: "user", content: structurePrompt(p.part, brief, researched[i].notes, p.n, exclude) }],
          schema: recommendSchema,
          maxTokens: 48000,
          effort: "medium",
          onProgress: (c) => {
            written[i] = c;
            send({ type: "progress", chars: written.reduce((a, b) => a + b, 0) });
          },
        }).catch((e) => {
          // If only one of two passes fails, keep the other half rather than losing everything.
          if (parts.length > 1) return { intro: "", categories: [], items: [], error: String(e?.message || e) } as Raw;
          throw e;
        }),
      ),
    );

    // Merge the passes: categories by id, items tagged as food or not.
    const categories: { id: string; name: string }[] = [];
    const raw: any[] = [];
    recs.forEach((rec, i) => {
      const cats = Array.isArray(rec.categories) ? rec.categories : [];
      const remap: Record<string, string> = {};
      cats.forEach((c) => {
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

    // Drop anything already over (or starting after the trip), and duplicates by name.
    const from = brief.startDate || now;
    const seen = new Set<string>(exclude);
    const live = raw.filter((x) => {
      const key = String(x.name).trim();
      if (seen.has(key)) return false;
      seen.add(key);
      if (x.availableTo && /^\d{4}-\d{2}-\d{2}$/.test(x.availableTo) && x.availableTo < from) return false;
      if (brief.endDate && x.availableFrom && /^\d{4}-\d{2}-\d{2}$/.test(x.availableFrom) && x.availableFrom > brief.endDate) return false;
      return true;
    });
    const dropped = raw.length - live.length;

    // 3) pin every place with Google Places (also gives rating, price range, website, and whether it has closed)
    const google = hasGoogle();
    send({ type: "status", text: google ? "正在用 Google 地图定位并读取评分…" : "正在整理地点坐标…" });
    const center = { lat: brief.centerLat, lng: brief.centerLng };
    const prefix = Date.now().toString(36);
    const items: Item[] = [];
    let closed = 0;
    const list = live.slice(0, 60);
    for (let i = 0; i < list.length; i += 8) {
      const batch = list.slice(i, i + 8);
      const hits: (PlaceHit | null)[] = await Promise.all(
        batch.map((x) =>
          google
            ? searchPlace(x.searchQuery || `${x.localName || x.name} ${brief.destination}`, { lat: Number(x.approxLat) || center.lat, lng: Number(x.approxLng) || center.lng }).catch(() => null)
            : Promise.resolve(null),
        ),
      );
      batch.forEach((x, j) => {
        const h = hits[j];
        const approx = { lat: Number(x.approxLat), lng: Number(x.approxLng) };
        const trust = !!h && (!approx.lat || km(approx, h) < (x.isDayTrip ? 150 : 60));
        if (trust && h!.status === "CLOSED_PERMANENTLY") {
          closed++;
          return;
        }
        const isFood = !!x._food;
        let cost = Number(x.costPerPerson) || 0;
        if (!cost && x.priceText) {
          // "人均 1,200–1,600 日元" -> 1400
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
          googlePrice: trust ? h!.price : undefined,
          status: trust ? h!.status : undefined,
          priceText: x.priceText && x.priceText !== "价格未知" ? String(x.priceText) : "",
          isFood,
          website: (trust && h!.website) || okUrl(x.website),
          bookingUrl: okUrl(x.bookingUrl),
        });
      });
      send({ type: "status", text: `${google ? "正在用 Google 地图定位" : "正在整理"}：${Math.min(i + 8, list.length)}/${list.length}` });
    }

    const catIds = new Set(categories.map((c) => c.id));
    const cats = categories.filter((c) => items.some((x) => x.category === c.id)).map((c, i) => ({ ...c, color: PALETTE[i % PALETTE.length] }));
    if (items.some((x) => !catIds.has(x.category))) cats.push({ id: "other", name: "其他", color: PALETTE[cats.length % PALETTE.length] });
    items.forEach((x) => {
      if (!catIds.has(x.category)) x.category = "other";
    });
    const notes = [dropped ? `已过滤 ${dropped} 个已结束或不在行程日期内的活动` : "", closed ? `${closed} 个已永久停业的地方` : ""].filter(Boolean).join("，");
    send({ type: "done", intro, categories: cats, items, sources, notes });
  });
}
