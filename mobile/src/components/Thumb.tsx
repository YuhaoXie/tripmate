// A place's picture (高德 photo, Wikipedia, or the place's own website — see lib/photos), or its category icon.
import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";
import { findPhoto } from "../lib/photos";
import type { Item } from "../lib/types";

type P = Pick<Item, "name" | "localName" | "photo" | "website" | "isFood" | "searchQuery">;

export default function Thumb({ x, size = 76, color = "#57606a", icon }: { x: P; size?: number; color?: string; icon?: string }) {
  const [uri, setUri] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    findPhoto(x).then((u) => live && setUri(u)).catch(() => {});
    return () => {
      live = false;
    };
  }, [x.name, x.localName, x.photo, x.website]);
  const box = { width: size, height: size, borderRadius: 12 };
  if (!uri || failed)
    return (
      <View style={[box, { backgroundColor: color + "22", alignItems: "center", justifyContent: "center" }]}>
        <Text style={{ color, fontSize: size * 0.36, fontWeight: "700" }}>{icon || x.name.slice(0, 1)}</Text>
      </View>
    );
  return <Image source={{ uri }} style={[box, { backgroundColor: "#0001" }]} resizeMode="cover" onError={() => setFailed(true)} accessibilityIgnoresInvertColors />;
}
