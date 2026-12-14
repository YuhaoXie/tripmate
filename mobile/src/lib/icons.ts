// An icon for each kind of place, from the category the AI chose (its id and Chinese name) and the place itself.
import type { Category, Item } from "./types";

const RULES: [RegExp, string][] = [
  [/咖啡|cafe|coffee|甜品|甜点|面包|dessert|bakery|茶/i, "☕"],
  [/酒吧|bar|夜生活|nightlife|小酒馆|pub|居酒屋/i, "🍸"],
  [/拉面|面|ramen|noodle/i, "🍜"],
  [/寿司|sushi|海鲜|seafood/i, "🍣"],
  [/市场|市集|market|夜市|小吃|street/i, "🏮"],
  [/餐|吃|美食|food|restaurant|料理|火锅|烧烤|bbq|菜/i, "🍽️"],
  [/寺|神社|庙|教堂|temple|shrine|church|宗教/i, "⛩️"],
  [/博物馆|美术馆|展|museum|gallery|艺术|art/i, "🏛️"],
  [/滑冰|冰场|冰上|skat/i, "⛸️"],
  [/滑雪|ski|雪/i, "⛷️"],
  [/公园|自然|户外|outdoor|山|湖|海|花园|garden|park|nature|徒步|hike/i, "🌳"],
  [/购物|商场|shopping|shop|mall|买/i, "🛍️"],
  [/夜景|观景|view|塔|tower|摩天轮/i, "🌃"],
  [/活动|节|演出|音乐|event|festival|show|圣诞|christmas/i, "🎉"],
  [/一日游|周边|day ?trip|郊区/i, "🚆"],
  [/历史|古|老城|old ?town|historic|建筑|landmark/i, "🏰"],
  [/景点|打卡|sight|attraction|必去|地标/i, "📸"],
  [/亲子|乐园|游乐|娱乐|play|kids|family|动物园|zoo|水族|室内/i, "🎡"],
  [/温泉|spa|onsen/i, "♨️"],
];

export function iconFor(cat: Pick<Category, "id" | "name"> | undefined, x?: Pick<Item, "isFood" | "isDayTrip">) {
  const key = `${cat?.name || ""} ${cat?.id || ""}`;
  for (const [re, icon] of RULES) if (re.test(key)) return icon;
  if (x?.isDayTrip) return "🚆";
  if (x?.isFood) return "🍽️";
  return "📍";
}
