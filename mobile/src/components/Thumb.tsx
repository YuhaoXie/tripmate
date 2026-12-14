// A place's photo (from Google / 高德), or a coloured tile with the first character when there is none.
import { useState } from "react";
import { Image, Text, View } from "react-native";
import { photoSource } from "../lib/places";
import type { Item } from "../lib/types";

export default function Thumb({ x, size = 76, color = "#57606a", icon }: { x: Pick<Item, "photo" | "name">; size?: number; color?: string; icon?: string }) {
  const [failed, setFailed] = useState(false);
  const src = failed ? null : photoSource(x.photo, Math.round(size * 3));
  const box = { width: size, height: size, borderRadius: 12 };
  if (!src)
    return (
      <View style={[box, { backgroundColor: color + "22", alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color, fontSize: size * 0.36, fontWeight: "700" }}>{icon || x.name.slice(0, 1)}</Text>
      </View>
    );
  return <Image source={src} style={[box, { backgroundColor: "#0001" }]} resizeMode="cover" onError={() => setFailed(true)} accessibilityIgnoresInvertColors />;
}
