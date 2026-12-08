import { dayRoute } from "@/lib/google";
import type { DayRoute } from "@/lib/types";

export const maxDuration = 60;

export async function POST(req: Request) {
  const { days, mode, optimize } = (await req.json()) as {
    days: { date: string; points: { id: string; lat: number; lng: number }[] }[];
    mode: "transit" | "drive";
    optimize: boolean;
  };
  const routes: DayRoute[] = await Promise.all(days.slice(0, 31).map((d) => dayRoute(d.date, d.points.slice(0, 26), mode, optimize)));
  return Response.json({ routes });
}
