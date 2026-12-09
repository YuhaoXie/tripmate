// Small date/format helpers (shared with the website's lib/client.ts).
export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const parseYmd = (s: string) => {
  const [a, b, c] = s.split("-").map(Number);
  return new Date(a, b - 1, c);
};
export function dateRange(a: string, b: string) {
  const out: string[] = [];
  if (!a || !b || a > b) return out;
  for (let d = parseYmd(a); ymd(d) <= b && out.length < 60; d.setDate(d.getDate() + 1)) out.push(ymd(d));
  return out;
}
export const WD = "日一二三四五六";
export const md = (s: string) => {
  const d = parseYmd(s);
  return `${d.getMonth() + 1}月${d.getDate()}日 周${WD[d.getDay()]}`;
};
export const toH = (t: string) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t || "");
  return m ? +m[1] + +m[2] / 60 : null;
};
export const hm = (h: number) => {
  const m = Math.round(h * 60);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
export const dur = (h: number) => (h >= 1 ? `${Math.round(h * 10) / 10} 小时` : `${Math.round(h * 60)} 分钟`);
