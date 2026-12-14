// Place lookup: Google Places (New) for destinations outside mainland China, 高德 (AMap) for mainland China.
// Coordinates are kept as each map provider uses them (GCJ-02 inside mainland China, WGS-84 elsewhere),
// which is also what both Google's and AMap's China road maps expect, so pins line up on either map.
import { Platform } from "react-native";
import { googleHeaders, KEYS } from "./config";
import type { Brief } from "./types";

export interface PlaceHit {
  placeId?: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  mapsUrl?: string;
  rating?: number;
  ratingCount?: number;
  website?: string;
  price?: string;
  priceMid?: number;
  status?: string;
  cityCode?: string;
  /** Google: photo resource name ("places/…/photos/…"); AMap: an image URL. */
  photo?: string;
  source: "google" | "amap";
}

const NOT_MAINLAND = /香港|澳门|澳門|台湾|台灣|Hong Kong|Macau|Macao|Taiwan/i;
/** Mainland China destinations use AMap data (Google has little POI data there). */
export const isMainland = (b: Pick<Brief, "country" | "destination">) =>
  /中国|China|PRC/i.test(b.country || "") && !NOT_MAINLAND.test(`${b.country} ${b.destination}`);

const LEVEL: Record<string, number> = { PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };

async function google(query: string, bias?: { lat: number; lng: number }): Promise<PlaceHit | null> {
  if (!KEYS.googleRest) return null;
  const fields = [
    "places.id", "places.displayName", "places.formattedAddress", "places.location", "places.googleMapsUri", "places.businessStatus",
    "places.rating", "places.userRatingCount", "places.websiteUri", "places.priceLevel", "places.priceRange", "places.photos",
  ];
  const body: any = { textQuery: query, languageCode: "zh-CN", pageSize: 1 };
  if (bias && isFinite(bias.lat) && isFinite(bias.lng) && (bias.lat || bias.lng))
    body.locationBias = { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 50000 } };
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-FieldMask": fields.join(","), ...googleHeaders() },
    body: JSON.stringify(body),
  });
  if (!r.ok) return null;
  const p: any = ((await r.json()) as any).places?.[0];
  if (!p?.location) return null;
  const a = p.priceRange?.startPrice?.units ? Number(p.priceRange.startPrice.units) : undefined;
  const b = p.priceRange?.endPrice?.units ? Number(p.priceRange.endPrice.units) : undefined;
  const cur = p.priceRange?.startPrice?.currencyCode || p.priceRange?.endPrice?.currencyCode || "";
  return {
    placeId: p.id,
    name: p.displayName?.text || query,
    address: p.formattedAddress || "",
    lat: p.location.latitude,
    lng: p.location.longitude,
    mapsUrl: p.googleMapsUri || "",
    rating: p.rating,
    ratingCount: p.userRatingCount,
    website: p.websiteUri,
    status: p.businessStatus,
    photo: p.photos?.[0]?.name,
    ...(a !== undefined || b !== undefined
      ? { price: `${cur} ${a ?? ""}${b !== undefined ? "–" + b : "+"}`.trim(), priceMid: a !== undefined && b !== undefined ? (a + b) / 2 : a ?? b }
      : p.priceLevel in LEVEL
        ? { price: "￥".repeat(Math.max(1, LEVEL[p.priceLevel])) }
        : {}),
    source: "google",
  };
}

/** AMap Web Service POI search (richer: rating and 人均 cost). Needs the AMap Web key. */
async function amapWeb(query: string, city: string, bias?: { lat: number; lng: number }): Promise<PlaceHit | null> {
  if (!KEYS.amapWeb) return null;
  const q = new URLSearchParams({ key: KEYS.amapWeb, keywords: query, region: city, page_size: "1", show_fields: "business,photos" });
  if (bias && bias.lat) q.set("location", `${bias.lng.toFixed(6)},${bias.lat.toFixed(6)}`);
  const r = await fetch(`https://restapi.amap.com/v5/place/text?${q}`);
  if (!r.ok) return null;
  const j: any = await r.json();
  const p = j.pois?.[0];
  if (j.status !== "1" || !p?.location) return null;
  const [lng, lat] = String(p.location).split(",").map(Number);
  const biz = p.business || {};
  const cost = Number(biz.cost) || undefined;
  return {
    placeId: p.id,
    name: p.name,
    address: [p.cityname, p.adname, p.address].filter((x: any) => typeof x === "string" && x).join(""),
    lat,
    lng,
    mapsUrl: amapUrl(p.name, lat, lng, p.id),
    rating: Number(biz.rating) || undefined,
    price: cost ? `人均 ¥${cost}` : undefined,
    priceMid: cost,
    cityCode: p.citycode,
    photo: Array.isArray(p.photos) && p.photos[0]?.url ? String(p.photos[0].url).replace(/^http:/, "https:") : undefined,
    source: "amap",
  };
}

/** A thumbnail for a place photo (Google photos need this app's key and headers; AMap photos are plain URLs). */
export function photoSource(photo: string | undefined, width = 240): { uri: string; headers?: Record<string, string> } | null {
  if (!photo) return null;
  if (/^https?:/.test(photo)) return { uri: photo };
  if (!KEYS.googleRest) return null;
  const h = googleHeaders();
  delete h["X-Goog-Api-Key"];
  return { uri: `https://places.googleapis.com/v1/${photo}/media?maxWidthPx=${width}&key=${KEYS.googleRest}`, headers: h };
}

/** AMap native SDK search (uses the Android key; no Web key needed). */
async function amapNative(query: string, city: string): Promise<PlaceHit | null> {
  if (Platform.OS !== "android") return null;
  try {
    const { searchPOI } = await import("expo-gaode-map");
    const res = await searchPOI({ keyword: query, city, pageSize: 1, pageNum: 1 });
    const p = res.pois?.[0];
    if (!p) return null;
    return {
      placeId: p.id,
      name: p.name,
      address: [p.cityName, p.adName, p.address].filter(Boolean).join(""),
      lat: p.location.latitude,
      lng: p.location.longitude,
      mapsUrl: amapUrl(p.name, p.location.latitude, p.location.longitude, p.id),
      cityCode: p.cityCode,
      source: "amap",
    };
  } catch {
    return null;
  }
}

export const amapUrl = (name: string, lat: number, lng: number, id?: string) =>
  id ? `https://uri.amap.com/marker?position=${lng},${lat}&name=${encodeURIComponent(name)}&poiid=${id}&callnative=1` : `https://uri.amap.com/marker?position=${lng},${lat}&name=${encodeURIComponent(name)}&callnative=1`;

export async function searchPlace(query: string, opts: { mainland: boolean; city: string; bias?: { lat: number; lng: number } }): Promise<PlaceHit | null> {
  try {
    if (opts.mainland) return (await amapWeb(query, opts.city, opts.bias)) || (await amapNative(query, opts.city));
    return await google(query, opts.bias);
  } catch {
    return null;
  }
}

export const placesConfigured = (mainland: boolean) => (mainland ? !!KEYS.amapWeb || Platform.OS === "android" : !!KEYS.googleRest);
