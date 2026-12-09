// Display helpers and links that open other apps (小红书, 大众点评, Tripadvisor, maps).
import { Linking } from "react-native";
import { isMainland } from "./places";
import type { Brief, Item } from "./types";
import { ymd } from "./util";

export const todayYmd = () => ymd(new Date());
export const isEnded = (x: Item, ref = todayYmd()) => !!x.availableTo && /^\d{4}-\d{2}-\d{2}$/.test(x.availableTo) && x.availableTo < ref;

export function priceLabel(x: Item, currency: string) {
  if (x.priceText) return x.priceText;
  if (x.costPerPerson) return `约 ${x.costPerPerson} ${currency}/人`;
  if (x.isFood === false) return "免费";
  return x.googlePrice ? "" : "价格未知";
}
export const ratingLabel = (x: Item) =>
  x.rating ? `${x.ratingSource === "amap" ? "高德" : "Google"} ${x.rating.toFixed(1)}★${x.ratingCount ? `（${x.ratingCount.toLocaleString()} 条）` : ""}` : "";

export interface AppLink {
  label: string;
  /** Tried in order: app deep links first, the last one is a web page. */
  urls: string[];
}

export function linksFor(x: Item, b: Brief): AppLink[] {
  const city = b.destination;
  const kw = encodeURIComponent(`${city} ${x.name}`);
  const kwLocal = encodeURIComponent(`${x.localName || x.name} ${city}`);
  const out: AppLink[] = [];
  out.push({
    label: "小红书",
    urls: [`xhsdiscover://search/result?keyword=${kw}`, `https://www.xiaohongshu.com/search_result?keyword=${kw}`],
  });
  if (isMainland(b)) {
    out.push({
      label: "大众点评",
      urls: [`dianping://searchshoplist?keyword=${encodeURIComponent(x.name)}`, `https://m.dianping.com/searchshop?keyword=${encodeURIComponent(x.name)}`],
    });
  } else {
    out.push({ label: "Tripadvisor", urls: [`https://www.tripadvisor.com/Search?q=${kwLocal}`] });
  }
  out.push({ label: isMainland(b) ? "高德地图" : "Google 地图", urls: [x.mapsUrl || `https://www.google.com/maps/search/?api=1&query=${kwLocal}`] });
  if (x.website) out.push({ label: "官网", urls: [x.website] });
  if (x.bookingUrl) out.push({ label: "订票 / 预订", urls: [x.bookingUrl] });
  return out;
}

/** Open the first URL that some installed app (or the browser) can handle. */
export async function openLink(l: AppLink) {
  for (const u of l.urls) {
    try {
      await Linking.openURL(u);
      return true;
    } catch {
      /* app not installed: try the next one */
    }
  }
  return false;
}
