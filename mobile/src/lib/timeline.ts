import type { Base, DayRoute, Item, Leg, Plan } from "./types";
import { estimateLeg } from "./geo";
import { toH } from "./util";

export interface Stop {
  item: Item;
  start: number;
  end: number;
  late: number; // hours later than the AI planned, because of real travel time
  legBefore: Leg | null;
  note: string;
}
export interface TLDay {
  date: string;
  title: string;
  overnight: string;
  stops: Stop[];
  legBack: Leg | null;
  load: number;
  travel: number;
  cap: number;
  status: { label: string; tone: "ok" | "warn" | "bad" };
  startPoint: { lat: number; lng: number; name: string } | null;
}

export const CAPS = { easy: 6, mid: 8, fast: 10.5 } as const;

export function statusOf(load: number, cap: number): TLDay["status"] {
  const r = load / cap;
  if (r <= 0.6) return { label: "轻松", tone: "ok" };
  if (r <= 1) return { label: "合适", tone: "ok" };
  if (r <= 1.2) return { label: "偏紧", tone: "warn" };
  return { label: "太满", tone: "bad" };
}

/** Ordered points for each day: start (base or last night's stay) -> stops -> base (unless staying overnight). */
export function dayPoints(plan: Plan, items: Record<string, Item>, base: Base | null, noReturn = false) {
  const out: { date: string; points: { id: string; lat: number; lng: number }[]; startName: string }[] = [];
  let prevStay: { id: string; lat: number; lng: number; name: string } | null = null;
  for (const d of plan.days) {
    const stops = d.items.map((x) => items[x.id]).filter(Boolean);
    if (!stops.length) {
      out.push({ date: d.date, points: [], startName: "" });
      continue;
    }
    const start = prevStay || (base ? { id: "__base", lat: base.lat, lng: base.lng, name: base.name } : null);
    const pts = [...(start ? [{ id: start.id, lat: start.lat, lng: start.lng }] : []), ...stops.map((s) => ({ id: s.id, lat: s.lat, lng: s.lng }))];
    const last = stops[stops.length - 1];
    if (d.overnight) prevStay = { id: "__stay_" + d.date, lat: last.lat, lng: last.lng, name: d.overnight };
    else {
      prevStay = null;
      if (base && !noReturn) pts.push({ id: "__base", lat: base.lat, lng: base.lng });
    }
    out.push({ date: d.date, points: pts, startName: start ? start.name : "" });
  }
  return out;
}

export function buildTimeline(
  plan: Plan,
  itemsById: Record<string, Item>,
  routes: Record<string, DayRoute>,
  base: Base | null,
  pace: keyof typeof CAPS,
  mode: "transit" | "drive",
  noReturn = false,
): TLDay[] {
  const capBase = CAPS[pace];
  const pts = dayPoints(plan, itemsById, base, noReturn);
  return plan.days.map((d, di) => {
    const route = routes[d.date];
    let planned = d.items.filter((x) => itemsById[x.id]);
    if (route?.order?.length) {
      const pos = new Map(route.order.map((id, i) => [id, i]));
      planned = [...planned].sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
    }
    const p = pts[di].points;
    const hasStart = p.length > 0 && p[0].id.startsWith("__");
    const legs: (Leg | null)[] = [];
    for (let i = 0; i + 1 < p.length; i++) legs.push(route?.legs?.[i] || estimateLeg(p[i], p[i + 1], mode));
    const stops: Stop[] = [];
    let prevEnd: number | null = null;
    planned.forEach((x, i) => {
      const it = itemsById[x.id];
      const ps = toH(x.start) ?? (prevEnd ?? 9.5);
      const pe = toH(x.end);
      const durH = pe != null && pe > ps ? pe - ps : it.durationHours;
      const leg = hasStart ? legs[i] : i > 0 ? legs[i - 1] : null;
      let start = ps;
      let late = 0;
      if (prevEnd != null && leg) {
        const arrive = prevEnd + leg.minutes / 60;
        if (arrive > ps) {
          late = arrive - ps;
          start = arrive;
        }
      }
      stops.push({ item: it, start, end: start + durH, late, legBefore: leg, note: x.note });
      prevEnd = start + durH;
    });
    const legBack = !d.overnight && base && !noReturn && legs.length ? legs[legs.length - 1] : null;
    const travel = legs.reduce((s, l) => s + (l ? l.minutes / 60 : 0), 0);
    const load = stops.reduce((s, x) => s + (x.end - x.start), 0) + travel;
    const cap = stops.some((s) => s.item.isDayTrip) ? capBase + 2 : capBase;
    return {
      date: d.date,
      title: d.title,
      overnight: d.overnight,
      stops,
      legBack,
      load,
      travel,
      cap,
      status: statusOf(load, cap),
      startPoint: hasStart ? { lat: p[0].lat, lng: p[0].lng, name: pts[di].startName } : null,
    };
  });
}
