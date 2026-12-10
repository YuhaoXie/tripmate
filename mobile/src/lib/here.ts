// Where the user is right now: GPS position, a readable place name, and whether it is mainland China.
import * as Location from "expo-location";
import { KEYS } from "./config";
import { inMainland, toMapCoords } from "./coords";

export interface Here {
  /** Map coordinates (GCJ-02 inside mainland China, WGS-84 elsewhere). */
  lat: number;
  lng: number;
  /** Raw GPS (WGS-84), for weather. */
  gpsLat: number;
  gpsLng: number;
  name: string;
  city: string;
  country: string;
  mainland: boolean;
}

export async function locate(): Promise<Here> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== "granted") throw new Error("没有定位权限。可以在系统设置里允许 TripMate 使用位置，或者直接输入你在哪里。");
  const timeout = <T,>(p: Promise<T>, ms: number) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
  let pos: Location.LocationObject | null = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60 * 1000, requiredAccuracy: 500 }).catch(() => null);
  if (!pos) pos = await timeout(Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), 15000).catch(() => null);
  if (!pos) pos = await Location.getLastKnownPositionAsync().catch(() => null);
  if (!pos) throw new Error("定位超时（可能在室内或没开定位服务）。可以直接输入你在哪里。");
  const { latitude: gpsLat, longitude: gpsLng } = pos.coords;
  const mainland = inMainland(gpsLat, gpsLng);
  const m = toMapCoords(gpsLat, gpsLng);
  let name = "",
    city = "",
    country = "";
  try {
    const a = (await Location.reverseGeocodeAsync({ latitude: gpsLat, longitude: gpsLng }))[0];
    if (a) {
      city = a.city || a.subregion || a.region || "";
      country = a.country || "";
      name = [a.district || a.street || "", city].filter(Boolean).join("，");
    }
  } catch {}
  if (!city && mainland && KEYS.amapWeb) {
    try {
      const j: any = await (await fetch(`https://restapi.amap.com/v3/geocode/regeo?key=${KEYS.amapWeb}&location=${m.lng.toFixed(6)},${m.lat.toFixed(6)}`)).json();
      const c = j.regeocode?.addressComponent;
      city = (Array.isArray(c?.city) ? "" : c?.city) || c?.province || "";
      name = [c?.district, c?.township].filter((x: any) => typeof x === "string" && x).join("") || city;
      country = "中国";
    } catch {}
  }
  if (mainland) country = "中国";
  return { lat: m.lat, lng: m.lng, gpsLat, gpsLng, name: name || city || "你的位置", city, country, mainland };
}
