import type { DayRoute, Leg, TravelMode } from "./types";
import { km, straightRoute } from "./geo";

const KEY = () => process.env.GOOGLE_SERVER_API_KEY || "";

export interface PlaceHit {
  placeId: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  mapsUrl: string;
  rating?: number;
  ratingCount?: number;
  website?: string;
  price?: string;
  priceMid?: number;
  priceLevel?: number;
  status?: string;
}

const LEVEL: Record<string, number> = { PRICE_LEVEL_FREE: 0, PRICE_LEVEL_INEXPENSIVE: 1, PRICE_LEVEL_MODERATE: 2, PRICE_LEVEL_EXPENSIVE: 3, PRICE_LEVEL_VERY_EXPENSIVE: 4 };
function money(m?: { currencyCode?: string; units?: string }) {
  return m?.units ? Number(m.units) : undefined;
}

/** Places API (New) Text Search: one best match near `bias`. */
export async function searchPlace(query: string, bias?: { lat: number; lng: number }, lang = "zh-CN"): Promise<PlaceHit | null> {
  if (!KEY()) return null;
  // Default "enterprise": adds rating, price range and website (Text Search Enterprise SKU).
  const enterprise = process.env.PLACES_DETAIL_LEVEL !== "pro";
  const fields = ["places.id", "places.displayName", "places.formattedAddress", "places.location", "places.googleMapsUri", "places.businessStatus"];
  if (enterprise) fields.push("places.rating", "places.userRatingCount", "places.websiteUri", "places.priceLevel", "places.priceRange");
  const body: any = { textQuery: query, languageCode: lang, pageSize: 1 };
  if (bias && isFinite(bias.lat) && isFinite(bias.lng) && (bias.lat || bias.lng))
    body.locationBias = { circle: { center: { latitude: bias.lat, longitude: bias.lng }, radius: 50000 } };
  const r = await fetch("https://places.googleapis.com/v1/places:searchText", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY(), "X-Goog-FieldMask": fields.join(",") },
    body: JSON.stringify(body),
  });
  if (!r.ok) return null;
  const j: any = await r.json();
  const p = j.places?.[0];
  if (!p?.location) return null;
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
    priceLevel: p.priceLevel in LEVEL ? LEVEL[p.priceLevel] : undefined,
    ...(() => {
      const a = money(p.priceRange?.startPrice), b = money(p.priceRange?.endPrice);
      const cur = p.priceRange?.startPrice?.currencyCode || p.priceRange?.endPrice?.currencyCode || "";
      if (a === undefined && b === undefined) return {};
      return { price: `${cur} ${a ?? ""}${b !== undefined ? "–" + b : "+"}`.trim(), priceMid: b !== undefined && a !== undefined ? (a + b) / 2 : (a ?? b) };
    })(),
  };
}

const parseSec = (s?: string) => (s ? parseFloat(s) : 0);
const ll = (p: { lat: number; lng: number }) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });

async function computeRoute(body: any, withOrder: boolean) {
  const mask = ["routes.duration", "routes.distanceMeters", "routes.polyline.encodedPolyline", "routes.legs.duration", "routes.legs.distanceMeters"];
  if (withOrder) mask.push("routes.optimizedIntermediateWaypointIndex");
  const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": KEY(), "X-Goog-FieldMask": mask.join(",") },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("Routes API " + r.status + ": " + (await r.text()).slice(0, 200));
  const j: any = await r.json();
  if (!j.routes?.length) throw new Error("没有找到路线");
  return j.routes[0];
}

/**
 * Real route for one day. `points` = [base, stop1, stop2, ..., base].
 * drive: one request with intermediates (optionally optimised order).
 * transit: transit can't take intermediate stops, so each leg is its own request; very short legs are walked.
 */
export async function dayRoute(
  date: string,
  points: { id: string; lat: number; lng: number }[],
  mode: "transit" | "drive",
  optimize: boolean,
): Promise<DayRoute> {
  if (!KEY() || points.length < 2) return straightRoute(date, points, mode);
  try {
    if (mode === "drive") {
      const mids = points.slice(1, -1);
      const doOpt = optimize && mids.length > 1;
      const route = await computeRoute(
        {
          origin: ll(points[0]),
          destination: ll(points[points.length - 1]),
          intermediates: mids.map(ll),
          travelMode: "DRIVE",
          optimizeWaypointOrder: doOpt,
          languageCode: "zh-CN",
        },
        doOpt,
      );
      let order: string[] | undefined;
      if (doOpt && Array.isArray(route.optimizedIntermediateWaypointIndex))
        order = route.optimizedIntermediateWaypointIndex.map((i: number) => mids[i].id);
      const legs: Leg[] = (route.legs || []).map((l: any) => ({
        minutes: Math.round(parseSec(l.duration) / 60),
        km: (l.distanceMeters || 0) / 1000,
        mode: "drive" as TravelMode,
      }));
      return { date, polylines: [route.polyline?.encodedPolyline || ""], legs, order, estimated: false };
    }
    // transit / walk per leg
    const legsP = points.slice(0, -1).map(async (a, i) => {
      const b = points[i + 1];
      const walk = km(a, b) < 1.2;
      try {
        const route = await computeRoute(
          { origin: ll(a), destination: ll(b), travelMode: walk ? "WALK" : "TRANSIT", languageCode: "zh-CN" },
          false,
        );
        return {
          poly: route.polyline?.encodedPolyline || "",
          leg: { minutes: Math.round(parseSec(route.duration) / 60), km: (route.distanceMeters || 0) / 1000, mode: (walk ? "walk" : "transit") as TravelMode },
        };
      } catch {
        // Transit may be unavailable (e.g. rural day trips): fall back to driving for that leg.
        const route = await computeRoute({ origin: ll(a), destination: ll(b), travelMode: "DRIVE", languageCode: "zh-CN" }, false);
        return {
          poly: route.polyline?.encodedPolyline || "",
          leg: { minutes: Math.round(parseSec(route.duration) / 60), km: (route.distanceMeters || 0) / 1000, mode: "drive" as TravelMode },
        };
      }
    });
    const res = await Promise.all(legsP);
    return { date, polylines: res.map((r) => r.poly), legs: res.map((r) => r.leg), estimated: false };
  } catch {
    return straightRoute(date, points, mode);
  }
}
