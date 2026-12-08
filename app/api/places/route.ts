import { searchPlace } from "@/lib/google";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const q = (u.searchParams.get("q") || "").slice(0, 200);
  const lat = Number(u.searchParams.get("lat")), lng = Number(u.searchParams.get("lng"));
  if (!q) return Response.json({ hit: null });
  const hit = await searchPlace(q, isFinite(lat) && isFinite(lng) ? { lat, lng } : undefined).catch(() => null);
  return Response.json({ hit, configured: !!process.env.GOOGLE_SERVER_API_KEY });
}
