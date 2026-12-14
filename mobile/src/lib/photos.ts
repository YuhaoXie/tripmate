// A representative picture for a place, found for free (no Google photos):
//   1. 高德's photo (mainland China places already carry one);
//   2. the lead image of the place's Wikipedia article (exact article title, Chinese then the local-language/English name);
//   3. the preview image (og:image) of the place's own website.
// Looked up only when a card is shown, and remembered on the phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Item } from "./types";

const KEY = "tripmate.photos.v1";
let cache: Record<string, string> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
const inflight = new Map<string, Promise<string>>();

async function load() {
  if (cache) return cache;
  try {
    cache = JSON.parse((await AsyncStorage.getItem(KEY)) || "{}");
  } catch {
    cache = {};
  }
  return cache!;
}
function remember(k: string, v: string) {
  cache![k] = v;
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch(() => {}), 1500);
}

// A few lookups at a time, so a long list does not fire dozens of requests at once.
let running = 0;
const queue: (() => void)[] = [];
async function slot<T>(f: () => Promise<T>): Promise<T> {
  if (running >= 3) await new Promise<void>((r) => queue.push(r));
  running++;
  try {
    return await f();
  } finally {
    running--;
    queue.shift()?.();
  }
}

async function get(url: string, ms = 8000): Promise<Response | null> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "TripMate/1.0 (Android travel planner)" } });
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function wiki(lang: string, title: string): Promise<string> {
  if (!title.trim()) return "";
  const q = `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages&piprop=thumbnail&pithumbsize=400&titles=${encodeURIComponent(title.trim())}`;
  const r = await get(q);
  if (!r?.ok) return "";
  const j: any = await r.json().catch(() => null);
  const pages = Object.values(j?.query?.pages || {}) as any[];
  const p = pages.find((x) => x?.thumbnail?.source && !("missing" in x));
  // Skip maps, flags and logos: they are not pictures of the place.
  const src: string = p?.thumbnail?.source || "";
  return /\.svg|locator|location_map|flag_of|logo/i.test(src) ? "" : src;
}

async function ogImage(site: string): Promise<string> {
  if (!/^https?:\/\//.test(site)) return "";
  const r = await get(site, 8000);
  if (!r?.ok || !/html/i.test(r.headers.get("content-type") || "")) return "";
  const html = (await r.text().catch(() => "")).slice(0, 200000);
  const m =
    html.match(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)(?::src)?["'][^>]*content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i);
  if (!m) return "";
  try {
    const u = new URL(m[1].replace(/&amp;/g, "&"), r.url || site).toString();
    return u.startsWith("https://") ? u : "";
  } catch {
    return "";
  }
}

/** The article under the place's local name: Japanese / Korean names on their own Wikipedia, others on English then French. */
async function localWiki(name?: string): Promise<string> {
  if (!name?.trim()) return "";
  if (/[\u3040-\u30ff]/.test(name)) return wiki("ja", name);
  if (/[\uac00-\ud7af]/.test(name)) return wiki("ko", name);
  if (/[\u4e00-\u9fff]/.test(name)) return "";
  return (await wiki("en", name)) || (await wiki("fr", name));
}

/** The picture's URL, or "" when none was found. */
export async function findPhoto(x: Pick<Item, "name" | "localName" | "photo" | "website" | "isFood">): Promise<string> {
  if (x.photo && /^https?:/.test(x.photo)) return x.photo;
  const key = `${x.name}|${x.localName || ""}|${x.website || ""}`;
  const c = await load();
  if (key in c) return c[key];
  if (inflight.has(key)) return inflight.get(key)!;
  const p = slot(async () => {
    let url = "";
    // Restaurants and shops rarely have a Wikipedia article; their own website shows them best.
    if (!x.isFood) url = (await wiki("zh", x.name)) || (await localWiki(x.localName));
    if (!url && x.website) url = await ogImage(x.website);
    if (!url && x.isFood) url = await wiki("zh", x.name);
    remember(key, url);
    return url;
  }).finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}
