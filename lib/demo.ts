import demo from "./demo-data.json";
import type { Brief, ChatTurnResult, Item, Plan } from "./types";

export const demoBrief: Brief = {
  destination: "蒙特利尔",
  country: "加拿大",
  centerLat: 45.5085,
  centerLng: -73.5667,
  startDate: "",
  endDate: "",
  travelers: "两个人",
  interests: ["滑冰", "美食", "展览"],
  pace: "适中",
  budget: "中等",
  transport: "公共交通为主，偶尔自驾",
  stayArea: "市中心",
  notes: "演示模式",
  currency: "CAD",
};

export function demoChat(turns: number): ChatTurnResult {
  if (turns <= 1)
    return {
      reply: "（演示模式）好的！为了推荐得更准，想先问你几个问题：",
      questions: [
        { id: "when", question: "大概什么时候去？", options: ["这个月", "下个月", "还没定"], allowMultiple: false },
        { id: "who", question: "和谁一起？", options: ["情侣/夫妻", "朋友", "家人带小孩", "一个人"], allowMultiple: false },
        { id: "like", question: "更喜欢哪些？", options: ["美食", "户外", "博物馆展览", "夜生活", "购物"], allowMultiple: true },
      ],
      ready: false,
      brief: demoBrief,
    };
  return {
    reply: "（演示模式）了解了，我来为你整理一份蒙特利尔冬季推荐。配置 Claude API 密钥后，这一步会根据你说的地点联网搜索生成。",
    questions: [],
    ready: true,
    brief: demoBrief,
  };
}

export function demoRecommendations() {
  return { intro: demo.intro, categories: demo.categories, items: demo.items as unknown as Item[], sources: [] };
}

/** Very small greedy planner used only in demo mode. */
export function demoPlan(items: Item[], dates: string[], capHours: number): Plan {
  const pool = [...items].sort((a, b) => a.lng - b.lng);
  const days = dates.map((date) => ({ date, title: "", overnight: "", items: [] as Plan["days"][0]["items"] }));
  const unplaced: Plan["unplaced"] = [];
  const load = new Array(days.length).fill(0);
  const hm = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
  for (const it of pool) {
    const wd = (d: string) => new Date(d + "T12:00:00").getDay();
    let best = -1;
    for (let i = 0; i < days.length; i++) {
      const d = days[i].date;
      if (it.availableFrom && d < it.availableFrom) continue;
      if (it.availableTo && d > it.availableTo) continue;
      if (it.closedWeekdays.includes(wd(d))) continue;
      if (load[i] + it.durationHours > capHours) continue;
      if (best < 0 || load[i] < load[best]) best = i;
    }
    if (best < 0) {
      unplaced.push({ id: it.id, reason: "日期或当天时间放不下" });
      continue;
    }
    load[best] += it.durationHours + 0.4;
    days[best].items.push({ id: it.id, start: "", end: "", note: "" });
  }
  for (const d of days) {
    let t = 10;
    const its = d.items.map((x) => items.find((i) => i.id === x.id)!);
    its.sort((a, b) => (a.timeOfDay === "evening" ? 1 : 0) - (b.timeOfDay === "evening" ? 1 : 0));
    d.items = its.map((it) => {
      if (it.timeOfDay === "evening" && t < 19) t = 19;
      if (it.timeOfDay === "dinner" && t < 18) t = 18;
      const s = t;
      t += it.durationHours + 0.4;
      return { id: it.id, start: hm(s), end: hm(s + it.durationHours), note: "" };
    });
    d.title = its.length ? "演示安排" : "";
  }
  const max = Math.max(0, ...load);
  return {
    verdict: max > capHours * 0.95 ? "有点赶" : max < capHours * 0.5 ? "很轻松" : "刚刚好",
    summary: "（演示模式）这是一个简单算法排出的示例日程。配置 Claude API 密钥后，会由 AI 综合位置、开放时间和节奏来规划。",
    days: days.filter((d) => d.items.length),
    unplaced,
    warnings: [],
    tips: [],
    createdAt: Date.now(),
  };
}
