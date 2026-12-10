// GPS gives WGS-84; maps and POI data inside mainland China use GCJ-02 (both 高德 and Google's China map).
// Convert the phone's position before using it there, so "you are here" lines up with the map.

const HK_MO_TW = [
  [22.13, 113.82, 22.57, 114.45], // Hong Kong
  [22.10, 113.52, 22.22, 113.62], // Macau
  [21.8, 119.3, 25.4, 122.1], // Taiwan
];

/** Rough test for mainland China (bounding box minus HK, Macau, Taiwan). */
export function inMainland(lat: number, lng: number) {
  if (lng < 73.6 || lng > 135.1 || lat < 18.1 || lat > 53.6) return false;
  return !HK_MO_TW.some(([a, b, c, d]) => lat >= a && lat <= c && lng >= b && lng <= d);
}

const A = 6378245.0;
const EE = 0.00669342162296594323;
function tLat(x: number, y: number) {
  let r = -100 + 2 * x + 3 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  r += ((20 * Math.sin(y * Math.PI) + 40 * Math.sin((y / 3) * Math.PI)) * 2) / 3;
  r += ((160 * Math.sin((y / 12) * Math.PI) + 320 * Math.sin((y * Math.PI) / 30)) * 2) / 3;
  return r;
}
function tLng(x: number, y: number) {
  let r = 300 + x + 2 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x));
  r += ((20 * Math.sin(6 * x * Math.PI) + 20 * Math.sin(2 * x * Math.PI)) * 2) / 3;
  r += ((20 * Math.sin(x * Math.PI) + 40 * Math.sin((x / 3) * Math.PI)) * 2) / 3;
  r += ((150 * Math.sin((x / 12) * Math.PI) + 300 * Math.sin((x / 30) * Math.PI)) * 2) / 3;
  return r;
}

/** WGS-84 -> GCJ-02 (only changes points inside mainland China). */
export function toMapCoords(lat: number, lng: number) {
  if (!inMainland(lat, lng)) return { lat, lng };
  let dLat = tLat(lng - 105, lat - 35);
  let dLng = tLng(lng - 105, lat - 35);
  const rad = (lat / 180) * Math.PI;
  let magic = Math.sin(rad);
  magic = 1 - EE * magic * magic;
  const sq = Math.sqrt(magic);
  dLat = (dLat * 180) / (((A * (1 - EE)) / (magic * sq)) * Math.PI);
  dLng = (dLng * 180) / ((A / sq) * Math.cos(rad) * Math.PI);
  return { lat: lat + dLat, lng: lng + dLng };
}
