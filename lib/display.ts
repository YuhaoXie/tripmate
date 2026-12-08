// Small display helpers shared by the destination view and the printable PDF pages.
import type { Item } from "./types";

export const todayYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** An event whose last day is before `ref` (default today). */
export const isEnded = (x: Item, ref = todayYmd()) => !!x.availableTo && /^\d{4}-\d{2}-\d{2}$/.test(x.availableTo) && x.availableTo < ref;

export function priceLabel(x: Item, currency: string) {
  if (x.priceText) return x.priceText;
  if (x.costPerPerson) return `约 ${x.costPerPerson} ${currency}/人`;
  if (x.isFood === false) return "免费";
  return x.googlePrice ? "" : "价格未知";
}

export const ratingLabel = (x: Item) => (x.rating ? `Google ${x.rating.toFixed(1)}★${x.ratingCount ? `（${x.ratingCount.toLocaleString()} 条评价）` : ""}` : "");

export const mapsLink = (x: Item) => x.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(x.searchQuery || x.name)}`;

/** Opens 小红书 search for the place (notes and reviews); works in the app or the website. */
export const xhsLink = (x: Item, city: string) => `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(`${city} ${x.name}`)}`;

export function links(x: Item, city: string) {
  return [
    { label: "Google 地图", url: mapsLink(x) },
    x.website ? { label: "官网", url: x.website } : null,
    x.bookingUrl ? { label: "订票 / 预订", url: x.bookingUrl } : null,
    { label: "小红书评价", url: xhsLink(x, city) },
  ].filter(Boolean) as { label: string; url: string }[];
}
