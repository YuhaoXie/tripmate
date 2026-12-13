// 大交通 + 住宿: how to get there and back, and where to stay.
// - Flights: live fares from Ignav (Google-Flights-grade data) when a key is configured; otherwise AI-researched options.
// - Trains (mainland China): AI-researched train numbers/times from 12306 / 携程 pages, to confirm on 携程 or 12306.
// - Hotels: AI picks by area and budget, pinned on the map with ratings; live prices via 携程 (China) or Booking / Google.
// Every result comes with links that open the same search (dates, cities, people) on the booking sites.
import { research, structured, type Signal } from "./ai";
import { KEYS } from "./config";
import { isMainland, searchPlace } from "./places";
import { travelSchema } from "./schemas";
import type { Brief, Destination, Hotel, TravelInfo, TravelLeg, TravelOption } from "./types";
import { uid } from "./util";
import type { Progress } from "./pipeline";

const IGNAV = "https://ignav.com";

// ---------------------------------------------------------------- live flights (Ignav)
async function ignav(path: string, body?: any, method = "POST") {
  const r = await fetch(IGNAV + path, {
    method,
    headers: { "X-Api-Key": KEYS.ignav, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || `航班查询失败（${r.status}）`);
  return j;
}

/** City/airport name -> IATA code (prefers the AI's guess when it already looks like a code). */
async function airportCode(name: string, guess: string) {
  if (/^[A-Z]{3}$/.test(guess)) return guess;
  try {
    const list: any[] = await ignav(`/api/airports?q=${encodeURIComponent(name)}&limit=3`, undefined, "GET");
    return list?.[0]?.code || "";
  } catch {
    return "";
  }
}

const hhmm = (t: string) => (t || "").slice(11, 16) || t;
const dur = (m?: number | null) => (m ? `${Math.floor(m / 60)}小时${m % 60 ? (m % 60) + "分" : ""}` : "");

function legsOf(leg: any): TravelLeg[] {
  const segs: any[] = leg?.segments || [];
  return segs.map((s) => ({
    kind: "flight",
    from: s.departure_airport,
    to: s.arrival_airport,
    date: (s.departure_time_local || "").slice(0, 10),
    depart: hhmm(s.departure_time_local),
    arrive: hhmm(s.arrival_time_local),
    carrier: s.operating_carrier_name || s.marketing_carrier_code || "",
    number: `${s.marketing_carrier_code || ""}${s.flight_number || ""}`,
    duration: dur(s.duration_minutes),
    stops: 0,
  }));
}

async function liveFlights(o: { from: string; to: string; start: string; end: string; adults: number; market: string }): Promise<TravelOption[]> {
  const body: any = { origin: o.from, destination: o.to, departure_date: o.start, adults: Math.max(1, o.adults), market: o.market };
  const res = o.end && o.end > o.start ? await ignav("/api/fares/round-trip", { ...body, return_date: o.end }) : await ignav("/api/fares/one-way", body);
  const its: any[] = res.itineraries || [];
  if (!its.length) return [];
  const minutes = (it: any) => (it.outbound?.duration_minutes || 0) + (it.inbound?.duration_minutes || 0);
  const stops = (it: any) => Math.max(0, (it.outbound?.segments?.length || 1) - 1) + Math.max(0, (it.inbound?.segments?.length || 1) - 1);
  const cheapest = [...its].sort((a, b) => a.price.amount - b.price.amount)[0];
  const fastest = [...its].sort((a, b) => minutes(a) - minutes(b))[0];
  const nonstop = [...its].filter((x) => stops(x) === 0).sort((a, b) => a.price.amount - b.price.amount)[0];
  const best = [...its].sort((a, b) => stops(a) - stops(b) || a.price.amount - b.price.amount)[0];
  const picks: [string, any][] = [];
  const add = (t: string, it: any) => it && !picks.some(([, x]) => x.ignav_id === it.ignav_id) && picks.push([t, it]);
  add(nonstop ? "直飞" : "转机最少", nonstop || best);
  add("最便宜", cheapest);
  add("最快", fastest);
  its.slice(0, 6).forEach((it) => picks.length < 4 && add("其他选择", it));
  return picks.map(([title, it]) => {
    const out = legsOf(it.outbound);
    const back = legsOf(it.inbound);
    const n = stops(it);
    return {
      id: uid(),
      title,
      mode: "flight",
      outbound: out,
      inbound: back,
      price: `${Math.round(it.price.amount).toLocaleString()} ${it.price.currency}${o.adults > 1 ? `（${o.adults} 人总价）` : ""}${back.length ? "，往返" : ""}`,
      note: [n ? `共转机 ${n} 次` : "全程直飞", it.bags?.checked ? `含 ${it.bags.checked} 件托运` : "", it.price.status === "unverified" ? "价格待航司确认" : ""].filter(Boolean).join("；"),
      source: "live",
      observedAt: res.observed_at || new Date().toISOString(),
      ignavId: it.ignav_id,
    } as TravelOption;
  });
}

/** Booking links for a live fare (airline first). */
export async function bookingLinks(ignavId: string): Promise<{ label: string; url: string }[]> {
  const j = await ignav("/api/fares/booking-links", { ignav_id: ignavId });
  const links: any[] = (j.booking_options || []).flatMap((o: any) => o.links || []);
  links.sort((a, b) => (a.provider_type === "airline" ? 0 : 1) - (b.provider_type === "airline" ? 0 : 1));
  return links.slice(0, 6).map((l) => ({ label: `${l.provider_name}${l.price ? ` ${Math.round(l.price.amount)} ${l.price.currency}` : ""}`, url: l.url }));
}

// ---------------------------------------------------------------- links to booking sites
const ymd2 = (d: string) => d.replace(/-/g, "").slice(2); // 2027-01-15 -> 270115

export function searchLinks(o: { originName: string; destName: string; originCode: string; destCode: string; start: string; end: string; adults: number; domesticCN: boolean; dest: string }) {
  const links: { label: string; url: string }[] = [];
  const q = encodeURIComponent(`Flights from ${o.originCode || o.originName} to ${o.destCode || o.destName} on ${o.start}${o.end ? ` returning ${o.end}` : ""}`);
  if (o.domesticCN) {
    if (o.originCode && o.destCode)
      links.push({ label: "携程机票", url: `https://flights.ctrip.com/online/list/${o.end ? "round" : "oneway"}-${o.originCode.toLowerCase()}-${o.destCode.toLowerCase()}?depdate=${o.start}${o.end ? "_" + o.end : ""}&cabin=y_s&adult=${o.adults}` });
    links.push({ label: "携程火车票", url: `https://trains.ctrip.com/webapp/train/list?ticketType=0&dStation=${encodeURIComponent(o.originName)}&aStation=${encodeURIComponent(o.destName)}&dDate=${o.start}&rDate=${o.end || ""}` });
    links.push({ label: "12306", url: "https://www.12306.cn/index/" });
    links.push({ label: "携程酒店", url: `https://hotels.ctrip.com/hotels/list?keyword=${encodeURIComponent(o.dest)}&checkin=${o.start.replace(/-/g, "/")}&checkout=${(o.end || o.start).replace(/-/g, "/")}&adult=${o.adults}` });
  } else {
    links.push({ label: "Google 航班", url: `https://www.google.com/travel/flights?q=${q}&hl=zh-CN` });
    if (o.originCode && o.destCode)
      links.push({ label: "Skyscanner", url: `https://www.skyscanner.com/transport/flights/${o.originCode.toLowerCase()}/${o.destCode.toLowerCase()}/${ymd2(o.start)}/${o.end ? ymd2(o.end) + "/" : ""}?adultsv2=${o.adults}` });
    links.push({ label: "携程 Trip.com 机票", url: `https://www.trip.com/flights/${o.end ? "round" : "oneway"}?dcity=${(o.originCode || "").toLowerCase()}&acity=${(o.destCode || "").toLowerCase()}&ddate=${o.start}${o.end ? `&rdate=${o.end}` : ""}&adult=${o.adults}&locale=zh-CN` });
    links.push({ label: "Booking 酒店", url: `https://www.booking.com/searchresults.zh-cn.html?ss=${encodeURIComponent(o.dest)}&checkin=${o.start}&checkout=${o.end || o.start}&group_adults=${o.adults}&no_rooms=1` });
    links.push({ label: "Google 酒店", url: `https://www.google.com/travel/search?q=${encodeURIComponent("hotels in " + o.dest)}&hl=zh-CN` });
  }
  return links;
}

export function hotelLinks(h: Hotel, b: Brief, t: TravelInfo) {
  const cn = isMainland(b);
  const name = encodeURIComponent(h.localName || h.name);
  return cn
    ? [{ label: "携程", url: `https://hotels.ctrip.com/hotels/list?keyword=${encodeURIComponent(h.name)}&checkin=${t.start.replace(/-/g, "/")}&checkout=${t.end.replace(/-/g, "/")}` }]
    : [
        { label: "Booking", url: `https://www.booking.com/searchresults.zh-cn.html?ss=${name}&checkin=${t.start}&checkout=${t.end}&group_adults=${t.adults}&no_rooms=1` },
        { label: "Trip.com", url: `https://www.trip.com/hotels/list?keyword=${name}&checkin=${t.start}&checkout=${t.end}&adult=${t.adults}&locale=zh-CN` },
      ];
}

// ---------------------------------------------------------------- main search
export async function searchTravel(
  key: string,
  d: Destination,
  o: { origin: string; adults: number; start: string; end: string; market: string; onProgress?: Progress; signal?: Signal },
): Promise<TravelInfo> {
  const p = o.onProgress || (() => {});
  const b = d.brief;
  const cn = isMainland(b);
  const ctx = `从 ${o.origin || "（未提供出发地）"} 到 ${b.destination}（${b.country}），${o.start} 出发，${o.end} 返回，${o.adults} 人。同行：${b.travelers}；预算：${b.budget}；兴趣：${(b.interests || []).join("、")}。`;
  let ai: any = { originName: o.origin, originCode: "", destName: b.destination, destCode: "", options: [], hotels: [], notes: "" };

  if (key) {
    p({ status: "正在查交通方式和住宿区域…" });
    const r = await research({
      key,
      system: "你是严谨的出行顾问，擅长查机票、火车和住宿。用中文写要点笔记，信息要准确并注明来源。",
      prompt: `${ctx}
请联网查：
1. 怎么去和回来：${cn ? "国内优先比较高铁/动车和飞机。高铁请到 12306、携程火车票查当天实际开行的车次（车次号、出发到达时间、历时、二等座票价）；飞机请查哪些航空公司有直飞、大致起飞时间和参考价。" : "查有哪些航空公司直飞或常见转机方案、航班号、起飞到达时间、飞行时长、参考价格；如果陆路（火车/大巴/自驾）更合适也写出来。"}
   注意日期是 ${o.start}（去）和 ${o.end}（回），只写这两天实际有的班次，不要编造。
2. 住宿：适合这次行程的住宿区域（2–3 个，说明优缺点），每个区域推荐 2 家口碑好的酒店（${cn ? "参考携程、大众点评、小红书" : "参考 Booking、Google、Tripadvisor、小红书"}），写参考房价（每晚，当地货币）。
3. 出发城市和目的地的机场三字码（IATA），国内城市也写三字码（如上海 SHA、北京 BJS）。`,
      maxSearches: 8,
      onSearch: (q) => p({ search: q }),
      signal: o.signal,
    });
    p({ status: "正在整理方案…" });
    ai = await structured<any>({
      key,
      system: "你根据研究笔记整理出行方案。所有文字用简体中文。只写笔记里有依据的班次和酒店，不确定的在 note 里注明“以官网为准”。",
      messages: [
        {
          role: "user",
          content: `${ctx}

研究笔记：
${r.notes.slice(0, 50000)}

请输出：
- originName/destName：出发地和目的地城市中文名；originCode/destCode：机场或城市三字码（不知道填空字符串）。
- options：2–5 个往返方案（比如“高铁最快”“飞机直飞”“最便宜”），每个方案 outbound 是去程的每一段、inbound 是回程的每一段：kind（flight/train/bus/drive）、from/to（机场代码或车站名）、date（YYYY-MM-DD）、depart/arrive（HH:MM）、carrier（航空公司/铁路）、number（航班号/车次）、duration、stops（经停次数）。price 写参考总价和说明，note 写注意事项。
- hotels：4–6 家酒店，name 中文名、localName 当地原名、area 区域、why 一句理由（含口碑）、pricePerNight 参考价（如“每晚约 150 加元”）、searchQuery（地图搜索用的名称+城市）、approxLat/approxLng。
- notes：一两句总体建议（比如国内推荐坐高铁，或者提前多久订）。`,
        },
      ],
      schema: travelSchema,
      maxTokens: 12000,
      signal: o.signal,
      onText: (c) => p({ status: `正在整理方案…已写出 ${c} 字` }),
    });
  }

  // Live flight fares, when a fare key is configured and both ends have an airport code.
  let options: TravelOption[] = (Array.isArray(ai.options) ? ai.options : []).map((x: any) => ({
    id: uid(),
    title: x.title || "方案",
    mode: x.mode || "flight",
    outbound: Array.isArray(x.outbound) ? x.outbound : [],
    inbound: Array.isArray(x.inbound) ? x.inbound : [],
    price: x.price || "",
    note: x.note || "",
    source: "ai",
  }));
  let live = false;
  let liveNote = "";
  if (KEYS.ignav && o.origin) {
    p({ status: "正在查实时机票价格…" });
    try {
      const from = await airportCode(ai.originName || o.origin, String(ai.originCode || ""));
      const to = await airportCode(ai.destName || b.destination, String(ai.destCode || ""));
      if (from && to && from !== to) {
        ai.originCode = from;
        ai.destCode = to;
        const flights = await liveFlights({ from, to, start: o.start, end: o.end, adults: o.adults, market: o.market });
        if (flights.length) {
          live = true;
          // Real fares replace researched flight options; researched trains/buses stay.
          options = [...flights, ...options.filter((x) => x.mode !== "flight")];
        }
      }
    } catch (e: any) {
      liveNote = "实时机票暂时查不到（" + (e?.message || "网络问题") + "），下面是参考方案。";
    }
  }

  // Pin hotels on the map, with Google / 高德 ratings.
  p({ status: "正在定位酒店…" });
  const hotels: Hotel[] = [];
  for (const h of (Array.isArray(ai.hotels) ? ai.hotels : []).slice(0, 6)) {
    const hit = await searchPlace(h.searchQuery || `${h.localName || h.name} ${b.destination}`, {
      mainland: cn,
      city: b.destination,
      bias: { lat: Number(h.approxLat) || b.centerLat, lng: Number(h.approxLng) || b.centerLng },
    });
    hotels.push({
      id: uid(),
      name: h.name,
      localName: h.localName || "",
      area: h.area || "",
      why: h.why || "",
      pricePerNight: h.pricePerNight || "",
      lat: hit?.lat ?? (Number(h.approxLat) || b.centerLat),
      lng: hit?.lng ?? (Number(h.approxLng) || b.centerLng),
      address: hit?.address || "",
      rating: hit?.rating,
      ratingSource: hit?.source,
      mapsUrl: hit?.mapsUrl,
      website: hit?.website,
    });
  }

  const links = searchLinks({
    originName: ai.originName || o.origin,
    destName: ai.destName || b.destination,
    originCode: String(ai.originCode || ""),
    destCode: String(ai.destCode || ""),
    start: o.start,
    end: o.end,
    adults: o.adults,
    domesticCN: cn,
    dest: b.destination,
  });
  return {
    origin: o.origin,
    adults: o.adults,
    start: o.start,
    end: o.end,
    options,
    hotels,
    links,
    notes: [liveNote, ai.notes, key ? "" : "演示模式：设置 AI 密钥后才会联网查交通和住宿。"].filter(Boolean).join(" "),
    live,
    checkedAt: Date.now(),
  };
}

const legLine = (l: TravelLeg) => `${l.number || l.carrier} ${l.depart}→${l.arrive}`;

/** Extra constraints for the itinerary planner from the chosen transport. */
export function travelExtra(d: Destination) {
  const t = d.travel;
  const c = t?.options.find((x) => x.id === t.chosen);
  if (!t || !c) return "";
  const first = c.outbound[c.outbound.length - 1];
  const back = c.inbound[0];
  const parts: string[] = [];
  if (first?.arrive) parts.push(`第一天（${first.date || t.start}）${first.arrive} 到达 ${first.to}（${legLine(first)}），之后还要去住处放行李，当天行程从那以后开始`);
  if (back?.depart) parts.push(`最后一天（${back.date || t.end}）${back.depart} 从 ${back.from} 出发（${legLine(back)}），${back.kind === "flight" ? "需提前 2–3 小时到机场" : "需提前 40 分钟到车站"}，之前的行程要留够时间`);
  return parts.length ? `；交通：${parts.join("；")}` : "";
}
