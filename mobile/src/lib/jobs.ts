// The long AI tasks, in one place, so the phone (local mode) and the TripMate server run exactly the same code.
// Inputs and results are plain JSON: they travel between the phone and the server.
import type { Signal } from "./ai";
import { nowPlan, type NowAsk } from "./now";
import { makePlan, planRoutes, recommend, type Progress } from "./pipeline";
import { searchTravel } from "./travel";
import type { Base, Brief, ChatMessage, Destination, DayRoute, Item, Plan, TravelInfo } from "./types";
import { ymd } from "./util";

type RecResult = Awaited<ReturnType<typeof recommend>>;

export type JobInput =
  /** `market`: the phone's country code, for flight prices. */
  | { kind: "recommend"; destId: string; brief: Brief; chat: ChatMessage[]; market?: string }
  | { kind: "more"; destId: string; title: string; brief: Brief; exclude: string[]; focus: string }
  | {
      kind: "plan";
      destId: string;
      title: string;
      brief: Brief;
      items: Item[];
      all: Item[];
      dates: string[];
      pace: "easy" | "mid" | "fast";
      mode: "transit" | "drive";
      base: Base | null;
      extra: string;
      optimize: boolean;
      noReturn?: boolean;
    }
  | { kind: "travel"; destId: string; d: Destination; origin: string; adults: number; start: string; end: string; market: string }
  /** `startAt` is the phone's local wall-clock time, "YYYY-MM-DDTHH:mm:ss". */
  | { kind: "now"; destId: string; ask: Omit<NowAsk, "startAt"> & { startAt: string } };

export type JobKind = JobInput["kind"];

export type JobResult = {
  recommend: Destination;
  more: RecResult;
  plan: { p: Plan; routes: Record<string, DayRoute> };
  travel: TravelInfo;
  now: Destination;
};

/** Local wall-clock time as "YYYY-MM-DDTHH:mm:ss" (no time zone). */
export const localStamp = (d: Date) => new Date(+d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
const fromStamp = (s: string) => {
  const [a, b = "00:00:00"] = s.split("T");
  const [y, m, d] = a.split("-").map(Number);
  const [hh, mm, ss] = b.split(":").map(Number);
  return new Date(y, m - 1, d, hh || 0, mm || 0, ss || 0);
};

/** Trip dates from the brief (a week from now, 3 days, when not said). */
export function tripDates(b: Brief) {
  const now = new Date();
  const st = b.startDate || ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
  const end = b.endDate || ymd(new Date(+new Date(st + "T12:00:00") + 2 * 864e5));
  return { st, end };
}

const MODE: Record<string, string> = { 飞机: "flight", 火车: "train", 高铁: "train", 自驾: "drive", 大巴: "bus" };
/** Pick the transport option that matches how the user said they want to go. */
export function pickOption(t: TravelInfo, getThere?: string) {
  const want = MODE[(getThere || "").trim()];
  return (want && t.options.find((o) => o.mode === want)?.id) || t.options[0]?.id;
}

export function newTrip(id: string, b: Brief, chat: ChatMessage[], done: RecResult, travel?: TravelInfo): Destination {
  const { st, end } = tripDates(b);
  return {
    id,
    kind: "trip",
    title: b.destination || "新目的地",
    brief: b,
    intro: done.intro,
    categories: done.categories,
    items: done.items,
    sources: done.sources || [],
    filterNote: done.notes || "",
    chat: chat.map(({ role, content }) => ({ role, content })),
    selection: {
      ids: [],
      start: st,
      end,
      pace: /轻松/.test(b.pace) ? "easy" : /紧/.test(b.pace) ? "fast" : "mid",
      mode: /自驾|开车|租车/.test(b.transport) ? "drive" : "transit",
      extra: "",
      base: null,
      optimize: false,
    },
    plan: null,
    routes: {},
    ...(travel ? { travel: { ...travel, chosen: pickOption(travel, b.getThere) } } : {}),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export async function runJobInput(key: string, input: JobInput, o: { onProgress?: Progress; signal?: Signal } = {}): Promise<any> {
  const { onProgress, signal } = o;
  switch (input.kind) {
    case "recommend": {
      const b = input.brief;
      const { st, end } = tripDates(b);
      // Flights/trains and hotels are looked up at the same time when the user said where they leave from.
      const wantTravel = !!key && !!(b.origin || "").trim() && b.getThere !== "自驾";
      const [done, travel] = await Promise.all([
        recommend(key, b, { count: 50, signal, onProgress }),
        wantTravel
          ? searchTravel(key, { brief: b, title: b.destination } as Destination, { origin: b.origin!, adults: b.adults || 2, start: st, end, market: input.market || "US", signal }).catch(() => undefined)
          : Promise.resolve(undefined),
      ]);
      return newTrip(input.destId, b, input.chat, done, travel);
    }
    case "more":
      return recommend(key, input.brief, { exclude: input.exclude, focus: input.focus, count: 12, signal, onProgress });
    case "plan": {
      const p = await makePlan(key, {
        brief: input.brief,
        items: input.items,
        dates: input.dates,
        pace: input.pace,
        mode: input.mode,
        base: input.base,
        extra: input.extra,
        signal,
        onProgress: (e) => onProgress?.(e.chars ? { status: `AI 正在规划…已写出 ${e.chars} 字` } : e),
      });
      onProgress?.({ status: "正在计算真实路线…" });
      const routes = await planRoutes(p, input.all, input.base, input.mode, input.optimize, input.brief, input.noReturn).catch(() => ({}));
      return { p, routes };
    }
    case "travel":
      return searchTravel(key, input.d, { origin: input.origin, adults: input.adults, start: input.start, end: input.end, market: input.market, onProgress, signal });
    case "now": {
      const d = await nowPlan(key, { ...input.ask, startAt: fromStamp(input.ask.startAt) }, { signal, onProgress });
      return { ...d, id: input.destId };
    }
  }
}

/** Where the result is shown, and the notification text. */
export function noticeFor(input: JobInput, r: any): { title: string; body: string; url: string } {
  const url = `/trip/${input.destId}`;
  switch (input.kind) {
    case "recommend":
      return { title: `${r.title} 的推荐清单好了`, body: `共 ${r.items.length} 个推荐，点开挑想去的地方。`, url };
    case "more":
      return { title: "补充推荐好了", body: `${input.title} 新增了一些推荐。`, url };
    case "plan":
      return { title: "日程排好了", body: `${input.title}：${r.p.verdict}。${r.p.summary}`.slice(0, 120), url };
    case "travel":
      return { title: "交通和住宿查好了", body: `${input.d.title}：${r.options.length} 个交通方案，${r.hotels.length} 家酒店。`, url };
    case "now":
      return { title: "路线排好了", body: `${r.title}：${r.selection.ids.length} 站，点开就能出发。`, url };
  }
}
