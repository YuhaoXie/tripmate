export type TimeOfDay = "morning" | "daytime" | "evening" | "lunch" | "dinner" | "anytime";
export type TravelMode = "walk" | "transit" | "drive";

export interface Brief {
  destination: string;
  country: string;
  centerLat: number;
  centerLng: number;
  startDate: string;
  endDate: string;
  travelers: string;
  interests: string[];
  pace: string;
  budget: string;
  transport: string;
  stayArea: string;
  notes: string;
  currency: string;
  /** Where the trip starts from (for flights/trains); empty if already there. */
  origin?: string;
  adults?: number;
  /** How the user wants to get there: 飞机 / 火车 / 自驾 / 大巴 (empty = not said). */
  getThere?: string;
}

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface Item {
  id: string;
  name: string;
  localName: string;
  category: string;
  why: string;
  details: { what: string; how: string; when: string; cost: string; transport: string; tips: string };
  durationHours: number;
  timeOfDay: TimeOfDay;
  availableFrom: string; // YYYY-MM-DD or ""
  availableTo: string;
  closedWeekdays: number[]; // 0 = Sunday
  booking: string; // "" if not needed
  costPerPerson: number;
  area: string;
  isDayTrip: boolean;
  travelHoursFromCenter: number;
  searchQuery: string;
  lat: number;
  lng: number;
  address: string;
  located: "google" | "ai";
  placeId?: string;
  mapsUrl?: string;
  rating?: number;
  ratingCount?: number;
  /** Price as shown to the user, e.g. "人均 ¥80–120" or "门票 2,500 日元"; "" if unknown. */
  priceText?: string;
  /** Google's price range for the place, e.g. "CA$20–30", when Google has one. */
  googlePrice?: string;
  /** Photo URL from 高德 (mainland China); other places get one from photos.ts. */
  photo?: string;
  isFood?: boolean;
  website?: string;
  bookingUrl?: string;
  /** Google businessStatus: OPERATIONAL | CLOSED_TEMPORARILY | CLOSED_PERMANENTLY */
  status?: string;
  /** Who the rating came from. */
  ratingSource?: "google" | "amap";
  /** AMap city code (mainland China), used for transit routes. */
  cityCode?: string;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface Question {
  id: string;
  question: string;
  options: string[];
  allowMultiple: boolean;
}

export interface ChatTurnResult {
  reply: string;
  questions: Question[];
  ready: boolean;
  brief: Brief;
}

export interface PlanItem {
  id: string;
  start: string;
  end: string;
  note: string;
}

export interface PlanDay {
  date: string;
  title: string;
  overnight: string;
  items: PlanItem[];
}

export interface Plan {
  verdict: "很轻松" | "刚刚好" | "有点赶" | "太满了";
  summary: string;
  days: PlanDay[];
  unplaced: { id: string; reason: string }[];
  warnings: string[];
  tips: string[];
  createdAt: number;
}

export interface Leg {
  minutes: number;
  km: number;
  mode: TravelMode;
}

export interface DayRoute {
  date: string;
  polylines: string[]; // encoded polylines
  legs: Leg[]; // legs between consecutive points (base -> 1 -> 2 ... -> base)
  order?: string[]; // optimized order of item ids, if optimisation was requested
  estimated: boolean; // true when straight-line estimate (no Google key)
}

export interface Base {
  name: string;
  lat: number;
  lng: number;
  address: string;
}

export interface Selection {
  ids: string[];
  start: string;
  end: string;
  pace: "easy" | "mid" | "fast";
  mode: "transit" | "drive";
  extra: string;
  base: Base | null;
  optimize: boolean;
  /** "Now" outings start from where you are and do not return there. */
  noReturn?: boolean;
}

export interface TravelLeg {
  kind: "flight" | "train" | "bus" | "drive";
  from: string;
  to: string;
  date: string;
  depart: string;
  arrive: string;
  carrier: string;
  number: string;
  duration: string;
  stops: number;
}
export interface TravelOption {
  id: string;
  title: string;
  mode: TravelLeg["kind"];
  outbound: TravelLeg[];
  inbound: TravelLeg[];
  price: string;
  note: string;
  /** "live" = real-time fare search; "ai" = researched reference, check the links. */
  source: "live" | "ai";
  observedAt?: string;
  ignavId?: string;
}
export interface Hotel {
  id: string;
  name: string;
  localName: string;
  area: string;
  why: string;
  pricePerNight: string;
  lat: number;
  lng: number;
  address: string;
  rating?: number;
  ratingSource?: "google" | "amap";
  mapsUrl?: string;
  website?: string;
}
export interface TravelInfo {
  origin: string;
  adults: number;
  start: string;
  end: string;
  options: TravelOption[];
  chosen?: string;
  hotels: Hotel[];
  links: { label: string; url: string }[];
  notes: string;
  live: boolean;
  checkedAt: number;
}

export interface NowInfo {
  /** e.g. "2–3 小时" */
  duration: string;
  wants: string[];
  who: string;
  move: "walk" | "transit" | "drive";
  budget: string;
  extra: string;
  weather: string;
  startLabel: string;
}

export interface Destination {
  id: string;
  /** "trip" = planned ahead (J 人模式); "now" = what to do right now nearby (P 人模式). */
  kind?: "trip" | "now";
  travel?: TravelInfo;
  now?: NowInfo;
  title: string;
  brief: Brief;
  intro: string;
  categories: Category[];
  items: Item[];
  sources: { title: string; url: string }[];
  /** e.g. "已过滤 3 个已结束的活动" */
  filterNote?: string;
  chat: ChatMessage[];
  selection: Selection;
  plan: Plan | null;
  routes: Record<string, DayRoute>;
  createdAt: number;
  updatedAt: number;
}
