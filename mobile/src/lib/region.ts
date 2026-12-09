// Decide whether the phone is in mainland China (by IP), to pick 高德 or Google as the map.
import { KEYS } from "./config";

let cached: { inChina: boolean; country: string } | null = null;

async function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);
}

export async function detectRegion(): Promise<{ inChina: boolean; country: string }> {
  if (cached) return cached;
  // 1) Cloudflare trace gives the country of the current IP ("loc=CN"); it is reachable inside and outside China.
  try {
    const t = await withTimeout(fetch("https://www.cloudflare.com/cdn-cgi/trace").then((r) => r.text()), 5000);
    const loc = /loc=([A-Z]{2})/.exec(t)?.[1];
    if (loc) return (cached = { inChina: loc === "CN", country: loc });
  } catch {}
  // 2) AMap IP lookup: returns a province only for mainland China IPs.
  if (KEYS.amapWeb) {
    try {
      const j: any = await withTimeout(fetch(`https://restapi.amap.com/v3/ip?key=${KEYS.amapWeb}`).then((r) => r.json()), 5000);
      if (j.status === "1") return (cached = { inChina: typeof j.province === "string" && j.province.length > 0, country: j.province ? "CN" : "" });
    } catch {}
  }
  // 3) Can't reach either: if Google can't be reached either, we are most likely in China.
  try {
    await withTimeout(fetch("https://www.google.com/generate_204"), 4000);
    return (cached = { inChina: false, country: "" });
  } catch {
    return (cached = { inChina: true, country: "CN?" });
  }
}
