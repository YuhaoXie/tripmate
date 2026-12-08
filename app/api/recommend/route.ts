import { demoRecommendations } from "@/lib/demo";
import { km } from "@/lib/geo";
import { hasGoogle } from "@/lib/server";
import { searchPlace } from "@/lib/google";
import { recommendSchema } from "@/lib/schemas";
import { research, resolveKey, sse, structured, today } from "@/lib/server";
import type { Brief, Item } from "@/lib/types";

export const maxDuration = 300;

const PALETTE = ["#1f6feb", "#d1242f", "#8250df", "#0f8a7e", "#e36209", "#7d4e24", "#bf3989", "#2f6b3a", "#9a6700", "#57606a"];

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

export async function POST(req: Request) {
  const k = resolveKey(req);
  if (k instanceof Response) return k;
  const { brief, exclude = [], focus = "", count = 30 } = (await req.json()) as {
    brief: Brief;
    exclude?: string[];
    focus?: string;
    count?: number;
  };
  const n = Math.max(8, Math.min(40, count));

  return sse(async (send) => {
    if (k.mode === "demo") {
      send({ type: "status", text: "演示模式：载入示例数据…" });
      await new Promise((r) => setTimeout(r, 600));
      const d = demoRecommendations();
      send({ type: "done", ...d, categories: d.categories.map((c, i) => ({ ...c, color: PALETTE[i % PALETTE.length] })) });
      return;
    }

    // 1) research with live web search
    send({ type: "status", text: "正在联网查找最新信息…" });
    const { notes, sources } = await research({
      apiKey: k.key,
      system: `你是资深的当地旅行研究员。今天是 ${today()}。用中文写要点笔记。`,
      prompt: `${briefText(brief)}

请联网查找这次旅行值得推荐的地方和活动${focus ? `，这次重点找：${focus}` : ""}。覆盖：
1. 旅行日期内的当季活动、节庆、特展（写明具体日期）；
2. 经典景点和小众但口碑好的去处；
3. 当地特色美食、值得去的餐厅和咖啡馆；
4. 晚上可以做的事；
5. 3 小时车程内的一日游（如果适合）。
重点核实：现在是否还在营业、开放日期和时间、门票价格、是否需要预约。每条写上名称（附当地语言原名）、地址、一句理由。
${exclude.length ? `以下已经推荐过，不要重复：${exclude.slice(0, 80).join("、")}` : ""}`,
      maxSearches: 8,
      onSearch: (q) => send({ type: "search", query: q }),
    });

    // 2) turn notes into structured recommendations
    send({ type: "status", text: "正在整理成推荐清单…" });
    const rec = await structured<{ intro: string; categories: { id: string; name: string }[]; items: any[] }>({
      apiKey: k.key,
      system: "你把旅行研究笔记整理成结构化的推荐清单。所有文字用简体中文。只使用笔记里有依据的信息；不确定的营业信息要在 tips 里提醒用户出发前确认。",
      messages: [
        {
          role: "user",
          content: `${briefText(brief)}

研究笔记：
${notes.slice(0, 60000)}

请整理出约 ${n} 个推荐（不要重复${exclude.length ? "，也不要包含：" + exclude.slice(0, 80).join("、") : ""}）：
- categories：5–8 个类别，id 用英文短词；每个 item 的 category 必须是其中一个 id。
- id 用 r1、r2… 依次编号。
- name：中文名（如果有常用中文译名），localName：当地语言原名。
- why：一句话说明为什么值得去。
- details：what 是什么；how 怎么玩/点什么；when 最佳时间、营业或开放时间、活动日期；cost 费用；transport 怎么去；tips 小贴士（需提前确认的写在这里）。每项 1–3 句。
- durationHours：建议停留小时数（一日游包含当地游玩时间，不含往返车程）。
- timeOfDay：morning/daytime/evening/lunch/dinner/anytime。
- availableFrom/availableTo：只在有明确开放期（节庆、特展、季节性活动）时填 YYYY-MM-DD，否则空字符串。
- closedWeekdays：每周固定休息日（0=周日…6=周六），没有就空数组。
- booking：需要预约/买票就写怎么约，不需要就空字符串。
- costPerPerson：每人大约花费，当地货币（${brief.currency || "当地货币"}）数字，免费填 0。
- area：所在区域/街区；isDayTrip：是否离市中心较远需要专门安排一天；travelHoursFromCenter：从市中心单程交通小时数（市区内填 0）。
- searchQuery：用于在 Google 地图搜索的精确名称+城市（用当地语言或英文）。
- approxLat/approxLng：你所知的大致坐标；address：地址。
- intro：两三句话的总体介绍。`,
        },
      ],
      schema: recommendSchema,
      maxTokens: 32000,
      effort: "medium",
      onProgress: (c) => send({ type: "progress", chars: c }),
    });

    // 3) pin every place on the map with Google Places
    const google = hasGoogle();
    send({ type: "status", text: google ? "正在用 Google 地图定位每个地点…" : "正在整理地点坐标…" });
    const center = { lat: brief.centerLat, lng: brief.centerLng };
    const prefix = Date.now().toString(36);
    const items: Item[] = [];
    // Normalise: DeepSeek follows the schema from the prompt, not by enforcement, so fill any gaps.
    rec.categories = Array.isArray(rec.categories) ? rec.categories : [];
    const raw = (Array.isArray(rec.items) ? rec.items : []).filter((x) => x && x.name).slice(0, 45);
    if (!raw.length) throw new Error("AI 没有返回推荐，请再试一次。");
    for (let i = 0; i < raw.length; i += 6) {
      const batch = raw.slice(i, i + 6);
      const hits = await Promise.all(
        batch.map((x) => (google ? searchPlace(x.searchQuery || `${x.localName || x.name} ${brief.destination}`, { lat: x.approxLat || center.lat, lng: x.approxLng || center.lng }).catch(() => null) : Promise.resolve(null))),
      );
      batch.forEach((x, j) => {
        const h = hits[j];
        const approx = { lat: x.approxLat, lng: x.approxLng };
        const trust = h && (!approx.lat || km(approx, h) < (x.isDayTrip ? 150 : 60));
        items.push({
          id: `${prefix}-${x.id}`,
          name: String(x.name),
          localName: x.localName || "",
          category: x.category,
          why: x.why || "",
          details: { what: "", how: "", when: "", cost: "", transport: "", tips: "", ...(x.details || {}) },
          durationHours: Math.max(0.25, Math.min(12, Number(x.durationHours) || 1.5)),
          timeOfDay: ["morning", "daytime", "evening", "lunch", "dinner", "anytime"].includes(x.timeOfDay) ? x.timeOfDay : "anytime",
          availableFrom: x.availableFrom || "",
          availableTo: x.availableTo || "",
          closedWeekdays: (Array.isArray(x.closedWeekdays) ? x.closedWeekdays : []).filter((w: number) => w >= 0 && w <= 6),
          booking: x.booking || "",
          costPerPerson: Number(x.costPerPerson) || 0,
          area: x.area || "",
          isDayTrip: !!x.isDayTrip,
          travelHoursFromCenter: Number(x.travelHoursFromCenter) || 0,
          searchQuery: x.searchQuery || "",
          lat: trust ? h!.lat : Number(x.approxLat) || center.lat,
          lng: trust ? h!.lng : Number(x.approxLng) || center.lng,
          address: trust ? h!.address : x.address || "",
          located: trust ? "google" : "ai",
          placeId: trust ? h!.placeId : undefined,
          mapsUrl: trust ? h!.mapsUrl : undefined,
          rating: trust ? h!.rating : undefined,
          ratingCount: trust ? h!.ratingCount : undefined,
        });
      });
      send({ type: "status", text: `${google ? "正在用 Google 地图定位" : "正在整理"}：${Math.min(i + 6, raw.length)}/${raw.length}` });
    }
    const catIds = new Set(rec.categories.map((c) => c.id));
    const cats = rec.categories.map((c, i) => ({ ...c, color: PALETTE[i % PALETTE.length] }));
    if (items.some((x) => !catIds.has(x.category))) cats.push({ id: "other", name: "其他", color: PALETTE[cats.length % PALETTE.length] });
    items.forEach((x) => { if (!catIds.has(x.category)) x.category = "other"; });
    send({ type: "done", intro: rec.intro, categories: cats, items, sources });
  });
}
