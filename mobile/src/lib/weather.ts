// Current weather and the next few hours from Open-Meteo (free, no key), for the "now" planner.
const CODES: Record<number, string> = {
  0: "晴", 1: "大致晴", 2: "多云", 3: "阴", 45: "雾", 48: "雾凇", 51: "小毛毛雨", 53: "毛毛雨", 55: "大毛毛雨", 56: "冻毛毛雨", 57: "冻毛毛雨",
  61: "小雨", 63: "中雨", 65: "大雨", 66: "冻雨", 67: "冻雨", 71: "小雪", 73: "中雪", 75: "大雪", 77: "雪粒", 80: "阵雨", 81: "阵雨", 82: "强阵雨",
  85: "阵雪", 86: "强阵雪", 95: "雷雨", 96: "雷雨伴冰雹", 99: "强雷雨伴冰雹",
};

export async function weatherNow(lat: number, lng: number): Promise<string> {
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&forecast_hours=6&timezone=auto`;
    const r = await Promise.race([fetch(u), new Promise<Response>((_, rej) => setTimeout(() => rej(new Error("timeout")), 6000))]);
    const j: any = await r.json();
    const c = j.current;
    const pr = Math.max(...((j.hourly?.precipitation_probability as number[]) || [0]));
    const later = (j.hourly?.weather_code as number[] | undefined)?.slice(1).map((x) => CODES[x]).filter(Boolean);
    return `现在 ${Math.round(c.temperature_2m)}°C（体感 ${Math.round(c.apparent_temperature)}°C），${CODES[c.weather_code] || "天气未知"}，风速 ${Math.round(c.wind_speed_10m)} km/h；接下来几小时降水概率最高 ${pr}%${later?.length ? `，${[...new Set(later)].join("转")}` : ""}。`;
  } catch {
    return "";
  }
}
