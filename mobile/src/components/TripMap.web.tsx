// Web preview only (used for testing layouts in a browser): a simple dot plot instead of a real map.
import { Text, View } from "react-native";
import { C } from "../ui/theme";
import type { TripMapProps } from "./TripMap";
export type { MapRoute, TripMapProps } from "./TripMap";

export default function TripMap(p: TripMapProps) {
  const xs = p.items.map((x) => x.lng), ys = p.items.map((x) => x.lat);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const cat = Object.fromEntries(p.categories.map((c) => [c.id, c.color]));
  return (
    <View style={{ flex: 1, backgroundColor: "#dfe8e4" }}>
      <Text style={{ position: "absolute", top: 8, left: 8, color: C.mute, fontSize: 12 }}>{p.provider === "amap" ? "高德地图（预览）" : "Google 地图（预览）"}</Text>
      {p.items.map((x) => (
        <View key={x.id} style={{ position: "absolute", left: `${5 + 90 * ((x.lng - x0) / (x1 - x0 || 1))}%`, top: `${5 + 90 * (1 - (x.lat - y0) / (y1 - y0 || 1))}%`, width: p.selected.includes(x.id) ? 14 : 9, height: p.selected.includes(x.id) ? 14 : 9, borderRadius: 9, backgroundColor: cat[x.category] || "#555" }} />
      ))}
    </View>
  );
}
