import { demoPlan } from "@/lib/demo";
import { planSchema } from "@/lib/schemas";
import { resolveKey, sse, structured } from "@/lib/server";
import type { Base, Brief, Item, Plan } from "@/lib/types";

export const maxDuration = 300;

const WD = "日一二三四五六";

export async function POST(req: Request) {
  const k = resolveKey(req);
  if (k instanceof Response) return k;
  const { brief, items, dates, pace, mode, base, extra } = (await req.json()) as {
    brief: Brief;
    items: Item[];
    dates: string[];
    pace: "easy" | "mid" | "fast";
    mode: "transit" | "drive";
    base: Base | null;
    extra: string;
  };
  const cap = { easy: 6, mid: 8, fast: 10.5 }[pace] ?? 8;

  return sse(async (send) => {
    if (k.mode === "demo") {
      send({ type: "status", text: "演示模式：用简单算法排程…" });
      send({ type: "done", plan: demoPlan(items, dates, cap) });
      return;
    }
    send({ type: "status", text: "AI 正在分析位置、开放时间和节奏…" });
    const list = items.map((x) => ({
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
    const plan = await structured<Omit<Plan, "createdAt">>({
      apiKey: k.key,
      system: "你是经验丰富的行程规划师，擅长把景点按地理位置和开放时间排成顺路、不累的日程。所有文字用简体中文。",
      messages: [
        {
          role: "user",
          content: `目的地：${brief.destination}（${brief.country}）。同行：${brief.travelers}。
可用日期：${dates.map((d) => `${d}（周${WD[new Date(d + "T12:00:00").getDay()]}）`).join("、")}
住处：${base ? `${base.name}，坐标 ${base.lat.toFixed(5)},${base.lng.toFixed(5)}` : "市中心（未指定）"}
交通方式：${mode === "drive" ? "自驾" : "公共交通 + 步行（一日游可包车或租车）"}
节奏：每天“活动+路上”大约不超过 ${cap} 小时；整天的一日游可以放宽到 ${cap + 2} 小时。
额外要求：${extra?.trim() || "无"}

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
      effort: "medium",
      onProgress: (c) => send({ type: "progress", chars: c }),
    });
    const arr = (v: any) => (Array.isArray(v) ? v : []);
    const clean = {
      verdict: ["很轻松", "刚刚好", "有点赶", "太满了"].includes(plan.verdict) ? plan.verdict : "刚刚好",
      summary: plan.summary || "",
      days: arr(plan.days).map((d: any) => ({ date: String(d.date || ""), title: d.title || "", overnight: d.overnight || "", items: arr(d.items).filter((x: any) => x && x.id) })),
      unplaced: arr(plan.unplaced),
      warnings: arr(plan.warnings),
      tips: arr(plan.tips),
    };
    send({ type: "done", plan: { ...clean, createdAt: Date.now() } });
  });
}
