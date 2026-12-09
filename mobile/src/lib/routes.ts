// Real travel routes for each day: Google Routes API outside mainland China, 高德 Web Service routes inside.
// Falls back to straight-line estimates when no key is configured or a request fails.
import { googleHeaders, KEYS } from "./config";
import { encodePolyline, km, straightRoute } from "./geo";
import type { DayRoute, Leg, TravelMode } from "./types";

type Pt = { id: string; lat: number; lng: number; cityCode?: string };

// ---------- Google ----------
const parseSec = (s?: string) => (s ? parseFloat(s) : 0);
const ll = (p: { lat: number; lng: number }) => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });

async function computeRoute(body: any, withOrder: boolean) {
  const mask = ["routes.duration", "routes.distanceMeters", "routes.polyline.encodedPolyline", "routes.legs.duration", "routes.legs.distanceMeters"];
  if (withOrder) mask.push("routes.optimizedIntermediateWaypointIndex");
  const r = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-FieldMask": mask.join(","), ...googleHeaders() },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error("Routes " + r.status);
  const j: any = await r.json();
  if (!j.routes?.length) throw new Error("no route");
  return j.routes[0];
}

async function googleDay(date: string, points: Pt[], mode: "transit" | "drive", optimize: boolean): Promise<DayRoute> {
  if (mode === "drive") {
    const mids = points.slice(1, -1);
    const doOpt = optimize && mids.length > 1;
    const route = await computeRoute(
      { origin: ll(points[0]), destination: ll(points[points.length - 1]), intermediates: mids.map(ll), travelMode: "DRIVE", optimizeWaypointOrder: doOpt, languageCode: "zh-CN" },
      doOpt,
    );
    const order = doOpt && Array.isArray(route.optimizedIntermediateWaypointIndex) ? route.optimizedIntermediateWaypointIndex.map((i: number) => mids[i].id) : undefined;
    const legs: Leg[] = (route.legs || []).map((l: any) => ({ minutes: Math.round(parseSec(l.duration) / 60), km: (l.distanceMeters || 0) / 1000, mode: "drive" as TravelMode }));
    return { date, polylines: [route.polyline?.encodedPolyline || ""], legs, order, estimated: false };
  }
  const res = await Promise.all(
    points.slice(0, -1).map(async (a, i) => {
      const b = points[i + 1];
      const walk = km(a, b) < 1.2;
      let route: any;
      let m: TravelMode = walk ? "walk" : "transit";
      try {
        route = await computeRoute({ origin: ll(a), destination: ll(b), travelMode: walk ? "WALK" : "TRANSIT", languageCode: "zh-CN" }, false);
      } catch {
        route = await computeRoute({ origin: ll(a), destination: ll(b), travelMode: "DRIVE", languageCode: "zh-CN" }, false);
        m = "drive";
      }
      return { poly: route.polyline?.encodedPolyline || "", leg: { minutes: Math.round(parseSec(route.duration) / 60), km: (route.distanceMeters || 0) / 1000, mode: m } };
    }),
  );
  return { date, polylines: res.map((r) => r.poly), legs: res.map((r) => r.leg), estimated: false };
}

// ---------- 高德 ----------
const lnglat = (p: { lat: number; lng: number }) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`;
const amapPath = (s: string) =>
  s
    .split(";")
    .map((x) => x.split(",").map(Number))
    .filter((x) => x.length === 2 && isFinite(x[0]))
    .map(([lng, lat]) => ({ lat, lng }));

async function amap(path: string, params: Record<string, string>) {
  const q = new URLSearchParams({ key: KEYS.amapWeb, ...params });
  const r = await fetch(`https://restapi.amap.com/${path}?${q}`);
  const j: any = await r.json();
  if (j.status !== "1") throw new Error(j.info || "amap");
  return j;
}

async function amapLeg(a: Pt, b: Pt, mode: "transit" | "drive"): Promise<{ poly: string; leg: Leg; estimated?: boolean }> {
  const dist = km(a, b);
  if (mode === "drive" || dist > 60) {
    const j = await amap("v5/direction/driving", { origin: lnglat(a), destination: lnglat(b), show_fields: "cost,polyline" });
    const p = j.route.paths[0];
    const pts = (p.steps || []).flatMap((s: any) => amapPath(s.polyline || ""));
    return { poly: encodePolyline(pts), leg: { minutes: Math.round(Number(p.cost?.duration || 0) / 60), km: Number(p.distance) / 1000, mode: "drive" } };
  }
  if (dist < 1.2) {
    const j = await amap("v5/direction/walking", { origin: lnglat(a), destination: lnglat(b), show_fields: "cost,polyline" });
    const p = j.route.paths[0];
    const pts = (p.steps || []).flatMap((s: any) => amapPath(s.polyline || ""));
    return { poly: encodePolyline(pts), leg: { minutes: Math.round(Number(p.cost?.duration || 0) / 60), km: Number(p.distance) / 1000, mode: "walk" } };
  }
  const city1 = a.cityCode || b.cityCode;
  const city2 = b.cityCode || a.cityCode;
  if (city1 && city2) {
    const j = await amap("v5/direction/transit/integrated", { origin: lnglat(a), destination: lnglat(b), city1, city2, show_fields: "cost,polyline" });
    const t = j.route?.transits?.[0];
    if (t) {
      const pts = (t.segments || []).flatMap((s: any) => [
        ...((s.walking?.steps || []).flatMap((x: any) => amapPath(x.polyline?.polyline || x.polyline || ""))),
        ...((s.bus?.buslines?.[0]?.polyline?.polyline || s.bus?.buslines?.[0]?.polyline) ? amapPath(s.bus.buslines[0].polyline.polyline || s.bus.buslines[0].polyline) : []),
        ...((s.railway?.polyline?.polyline) ? amapPath(s.railway.polyline.polyline) : []),
      ]);
      return {
        poly: encodePolyline(pts.length > 1 ? pts : [a, b]),
        leg: { minutes: Math.round(Number(t.cost?.duration || 0) / 60), km: Number(t.distance || 0) / 1000 || dist, mode: "transit" },
      };
    }
  }
  // No transit data: use driving time ×1.4 as a rough transit estimate.
  const d = await amapLeg(a, b, "drive");
  return { poly: d.poly, leg: { ...d.leg, minutes: Math.round(d.leg.minutes * 1.4 + 8), mode: "transit" }, estimated: true };
}

async function amapDay(date: string, points: Pt[], mode: "transit" | "drive"): Promise<DayRoute> {
  const res: { poly: string; leg: Leg; estimated?: boolean }[] = [];
  // Sequential: the AMap free tier limits requests per second.
  for (let i = 0; i < points.length - 1; i++) res.push(await amapLeg(points[i], points[i + 1], mode));
  return { date, polylines: res.map((r) => r.poly), legs: res.map((r) => r.leg), estimated: res.some((r) => r.estimated) };
}

export async function dayRoute(date: string, points: Pt[], mode: "transit" | "drive", optimize: boolean, mainland: boolean): Promise<DayRoute> {
  if (points.length < 2) return straightRoute(date, points, mode);
  try {
    if (mainland) {
      if (!KEYS.amapWeb) return straightRoute(date, points, mode);
      return await amapDay(date, points, mode);
    }
    if (!KEYS.googleRest) return straightRoute(date, points, mode);
    return await googleDay(date, points, mode, optimize);
  } catch {
    return straightRoute(date, points, mode);
  }
}
