// The map: 高德 (AMap) when the phone is in China, Google Maps elsewhere. Same props for both.
import { MapView as AMapView, Marker as AMarker, Polyline as APolyline } from "expo-gaode-map";
import { useEffect, useMemo, useRef, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import GMapView, { Marker as GMarker, Polyline as GPolyline, PROVIDER_GOOGLE } from "react-native-maps";
import { KEYS } from "../lib/config";
import { decodePolyline } from "../lib/geo";
import { iconFor } from "../lib/icons";
import type { Base, Category, Item } from "../lib/types";
import { Btn, s as ks } from "../ui/kit";
import { C } from "../ui/theme";
import Thumb from "./Thumb";

export interface MapRoute {
  date: string;
  color: string;
  polylines: string[];
  order: string[];
}

export interface TripMapProps {
  provider: "google" | "amap";
  items: Item[];
  categories: Category[];
  selected: string[];
  routes: MapRoute[];
  base: Base | null;
  /** Label on the base marker: "住" (where you stay) or "我" (where you are now). */
  baseLabel?: string;
  focusId: string | null;
  center: { lat: number; lng: number };
  onToggle: (id: string) => void;
  onFocus: (id: string | null) => void;
}

/** A map pin: the route number on a planned day, otherwise the place's category icon. Selected places are larger. */
function Pin({ color, label, icon, dim, big }: { color: string; label?: string; icon: string; dim?: boolean; big?: boolean }) {
  const size = label ? 28 : big ? 34 : 28;
  return (
    <View style={[st.pin, { width: size, height: size, borderRadius: size, backgroundColor: label ? color : "#fff", borderColor: label ? "#fff" : color, borderWidth: big ? 3 : 2, opacity: dim ? 0.35 : 1 }]}>
      {label ? <Text style={st.pinT}>{label}</Text> : <Text style={{ fontSize: size * 0.5 }}>{icon}</Text>}
    </View>
  );
}

export default function TripMap(p: TripMapProps) {
  const catColor = useMemo(() => Object.fromEntries(p.categories.map((c) => [c.id, c.color])), [p.categories]);
  const catBy = useMemo(() => Object.fromEntries(p.categories.map((c) => [c.id, c])), [p.categories]);
  const onRoute = useMemo(() => {
    const m: Record<string, { n: number; color: string }> = {};
    p.routes.forEach((r) => r.order.forEach((id, i) => (m[id] = { n: i + 1, color: r.color })));
    return m;
  }, [p.routes]);
  const lines = useMemo(
    () => p.routes.flatMap((r) => r.polylines.filter(Boolean).map((e, i) => ({ key: `${r.date}-${i}`, color: r.color, pts: decodePolyline(e) }))),
    [p.routes],
  );
  // What the camera should show: the routes if any, else everything. It is fitted only when that set changes
  // (opening the map, switching day), never when a place is (de)selected, so the user's zoom is kept.
  const routeKey = p.routes.map((r) => r.date + ":" + r.order.join(",")).join("|");
  const fitPts = useMemo(() => {
    // Without routes, fit the places in town: day trips far away would zoom the map out to a whole region.
    const town = p.items.filter((x) => !x.isDayTrip);
    const ids = p.routes.length ? p.routes.flatMap((r) => r.order) : (town.length ? town : p.items).map((x) => x.id);
    const pts = p.items.filter((x) => ids.includes(x.id)).map((x) => ({ latitude: x.lat, longitude: x.lng }));
    if (p.base) pts.push({ latitude: p.base.lat, longitude: p.base.lng });
    return pts.length ? pts : [{ latitude: p.center.lat, longitude: p.center.lng }];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, p.items.length, p.base?.lat, p.base?.lng]);

  const gRef = useRef<GMapView>(null);
  const aRef = useRef<any>(null);
  const [mapReady, setMapReady] = useState(false);
  // Custom marker views must render once before the native map snapshots them.
  const [track, setTrack] = useState(true);
  useEffect(() => {
    setTrack(true);
    const t = setTimeout(() => setTrack(false), 800);
    return () => clearTimeout(t);
  }, [p.selected, p.routes, p.items.length]);

  useEffect(() => {
    if (!mapReady) return;
    const t = setTimeout(() => {
      if (p.provider === "google")
        gRef.current?.fitToCoordinates(fitPts, { edgePadding: { top: 40, bottom: 40, left: 30, right: 30 }, animated: true });
      else aRef.current?.fitToCoordinates?.(fitPts, { paddingPx: 40, maxZoom: 16, singlePointZoom: 14, duration: 400 })?.catch?.(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [fitPts, mapReady, p.provider]);

  // Pan (without changing zoom) to a place picked from the list.
  useEffect(() => {
    if (!mapReady || !p.focusId) return;
    const x = p.items.find((i) => i.id === p.focusId);
    if (!x) return;
    if (p.provider === "google") gRef.current?.animateCamera({ center: { latitude: x.lat, longitude: x.lng } }, { duration: 400 });
    else aRef.current?.setCenter?.({ latitude: x.lat, longitude: x.lng }, true)?.catch?.(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.focusId, mapReady]);

  const focus = p.items.find((x) => x.id === p.focusId) || null;
  const markers = p.items.map((x) => {
    const r = onRoute[x.id];
    const sel = p.selected.includes(x.id);
    return { x, color: r ? r.color : catColor[x.category] || "#57606a", label: r ? String(r.n) : undefined, icon: iconFor(catBy[x.category], x), dim: p.routes.length > 0 && !r, big: sel };
  });

  const callout = focus ? (
    <View style={[st.callout, { flexDirection: "row", gap: 12 }]}>
      <Thumb x={focus} size={84} color={catColor[focus.category]} icon={iconFor(catBy[focus.category], focus)} />
      <View style={{ flex: 1 }}>
        <Text style={ks.h2} numberOfLines={1}>{focus.name}</Text>
        <Text style={ks.small} numberOfLines={2}>{focus.why}</Text>
        <View style={{ flexDirection: "row", gap: 8, marginTop: 8 }}>
          <Btn small kind={p.selected.includes(focus.id) ? "plain" : "pri"} title={p.selected.includes(focus.id) ? "取消选择" : "选这个"} onPress={() => p.onToggle(focus.id)} />
          <Btn small title="关闭" onPress={() => p.onFocus(null)} />
        </View>
      </View>
    </View>
  ) : null;

  // Without a key the native map SDKs refuse to start (Google's even crashes the app), so show a notice instead.
  if ((p.provider === "google" && !KEYS.google) || (p.provider === "amap" && !KEYS.hasAmapAndroid)) {
    return (
      <View style={{ flex: 1, padding: 20, gap: 10, justifyContent: "center", backgroundColor: C.soft }}>
        <Text style={ks.h2}>{p.provider === "amap" ? "高德地图" : "Google 地图"}还没有配置</Text>
        <Text style={ks.body}>
          这个安装包打包时没有填{p.provider === "amap" ? "高德地图 Android Key" : "Google Maps Android Key"}，所以暂时不能显示地图。推荐、日程和导出 PDF 都可以正常使用；配置好 Key 重新打包后，地图就会出现。
        </Text>
        {p.provider === "google" && KEYS.hasAmapAndroid ? <Text style={ks.small}>也可以在“设置 → 地图”里改用高德地图。</Text> : null}
        {p.provider === "amap" && KEYS.google ? <Text style={ks.small}>也可以在“设置 → 地图”里改用 Google 地图。</Text> : null}
      </View>
    );
  }

  if (p.provider === "amap") {
    return (
      <View style={{ flex: 1 }}>
        <AMapView
          ref={aRef}
          style={{ flex: 1 }}
          initialCameraPosition={{ target: { latitude: p.center.lat, longitude: p.center.lng }, zoom: 11 }}
          zoomControlsEnabled={false}
          worldMapSwitchEnabled
          onLoad={() => setMapReady(true)}
          onMapPress={() => p.onFocus(null)}>
          {lines.map((l) => (
            <APolyline key={l.key} points={l.pts} strokeColor={l.color} strokeWidth={10} />
          ))}
          {markers.map((m) => (
            <AMarker
              key={m.x.id + (m.label || "") + (m.big ? "s" : "") + (m.dim ? "d" : "")}
              position={{ latitude: m.x.lat, longitude: m.x.lng }}
              cacheKey={`${m.color}-${m.label || ""}-${m.icon}-${m.dim ? 1 : 0}-${m.big ? 1 : 0}`}
              onMarkerPress={() => p.onFocus(m.x.id)}>
              <Pin color={m.color} label={m.label} icon={m.icon} dim={m.dim} big={m.big} />
            </AMarker>
          ))}
          {p.base ? (
            <AMarker position={{ latitude: p.base.lat, longitude: p.base.lng }} cacheKey="base">
              <View style={st.base}><Text style={st.baseT}>{p.baseLabel || "住"}</Text></View>
            </AMarker>
          ) : null}
        </AMapView>
        {callout}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <GMapView
        ref={gRef}
        provider={PROVIDER_GOOGLE}
        style={{ flex: 1 }}
        initialRegion={{ latitude: p.center.lat, longitude: p.center.lng, latitudeDelta: 0.2, longitudeDelta: 0.2 }}
        toolbarEnabled={false}
        onMapReady={() => setMapReady(true)}
        onPress={() => p.onFocus(null)}>
        {lines.map((l) => (
          <GPolyline key={l.key} coordinates={l.pts} strokeColor={l.color} strokeWidth={5} />
        ))}
        {markers.map((m) => (
          <GMarker
            key={m.x.id}
            coordinate={{ latitude: m.x.lat, longitude: m.x.lng }}
            tracksViewChanges={track}
            onPress={(e) => {
              e.stopPropagation?.();
              p.onFocus(m.x.id);
            }}>
            <Pin color={m.color} label={m.label} icon={m.icon} dim={m.dim} big={m.big} />
          </GMarker>
        ))}
        {p.base ? (
          <GMarker coordinate={{ latitude: p.base.lat, longitude: p.base.lng }} tracksViewChanges={track}>
            <View style={st.base}><Text style={st.baseT}>{p.baseLabel || "住"}</Text></View>
          </GMarker>
        ) : null}
      </GMapView>
      {callout}
    </View>
  );
}

const st = StyleSheet.create({
  pin: { borderWidth: 2, borderColor: "#fff", alignItems: "center", justifyContent: "center", elevation: 3 },
  pinT: { color: "#fff", fontSize: 12, fontWeight: "700" },
  base: { width: 28, height: 28, borderRadius: 8, backgroundColor: C.ink, borderWidth: 2, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  baseT: { color: "#fff", fontSize: 13, fontWeight: "700" },
  callout: { position: "absolute", left: 12, right: 12, bottom: 12, backgroundColor: C.panel, borderRadius: 16, padding: 14, borderWidth: 1, borderColor: C.line, elevation: 6 },
});

