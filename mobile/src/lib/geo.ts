import type { DayRoute, Leg, TravelMode } from "./types";

export const R = Math.PI / 180;
export function km(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const x = (b.lng - a.lng) * R * Math.cos(((a.lat + b.lat) / 2) * R);
  const y = (b.lat - a.lat) * R;
  return 6371 * Math.hypot(x, y);
}

/** Rough travel estimate when no routing service is available. */
export function estimateLeg(a: { lat: number; lng: number }, b: { lat: number; lng: number }, mode: "transit" | "drive"): Leg {
  const d = km(a, b) * 1.3;
  if (d < 1.3) return { minutes: Math.round((d / 4.5) * 60), km: d, mode: "walk" };
  if (mode === "drive" || d > 30) return { minutes: Math.round((d / (d > 30 ? 80 : 30)) * 60 + 5), km: d, mode: "drive" };
  return { minutes: Math.round(12 + (d / 20) * 60), km: d, mode: "transit" };
}

/** Google encoded-polyline algorithm (used for straight-line fallback routes). */
export function encodePolyline(points: { lat: number; lng: number }[]) {
  let out = "", pLat = 0, pLng = 0;
  const enc = (v: number) => {
    v = v < 0 ? ~(v << 1) : v << 1;
    let s = "";
    while (v >= 0x20) {
      s += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
      v >>= 5;
    }
    return s + String.fromCharCode(v + 63);
  };
  for (const p of points) {
    const la = Math.round(p.lat * 1e5), lo = Math.round(p.lng * 1e5);
    out += enc(la - pLat) + enc(lo - pLng);
    pLat = la;
    pLng = lo;
  }
  return out;
}

export function straightRoute(date: string, pts: { lat: number; lng: number }[], mode: "transit" | "drive"): DayRoute {
  const legs: Leg[] = [];
  for (let i = 0; i + 1 < pts.length; i++) legs.push(estimateLeg(pts[i], pts[i + 1], mode));
  return { date, polylines: [encodePolyline(pts)], legs, estimated: true };
}

export const modeLabel: Record<TravelMode, string> = { walk: "步行", transit: "公共交通", drive: "开车" };

/** Decode a Google encoded polyline into [lat, lng] points. */
export function decodePolyline(s: string): { latitude: number; longitude: number }[] {
  const out: { latitude: number; longitude: number }[] = [];
  let i = 0,
    lat = 0,
    lng = 0;
  while (i < s.length) {
    for (const k of [0, 1]) {
      let b,
        shift = 0,
        res = 0;
      do {
        b = s.charCodeAt(i++) - 63;
        res |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20 && i < s.length + 1);
      const d = res & 1 ? ~(res >> 1) : res >> 1;
      if (k === 0) lat += d;
      else lng += d;
    }
    out.push({ latitude: lat / 1e5, longitude: lng / 1e5 });
  }
  return out;
}
