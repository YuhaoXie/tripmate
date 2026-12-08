"use client";
import { APIProvider, AdvancedMarker, InfoWindow, Map, Polyline, useMap } from "@vis.gl/react-google-maps";
import { useEffect, useMemo, useState } from "react";
import type { Base, Category, Item } from "@/lib/types";

export interface MapRoute {
  date: string;
  color: string;
  polylines: string[];
  order: string[]; // item ids in visiting order
}

const KEY = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY || "";
const MAP_ID = process.env.NEXT_PUBLIC_GOOGLE_MAP_ID || "DEMO_MAP_ID";

function Fit({ pts, sig }: { pts: { lat: number; lng: number }[]; sig: string }) {
  const map = useMap();
  useEffect(() => {
    if (!map || !pts.length || typeof google === "undefined") return;
    const b = new google.maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    if (pts.length === 1) {
      map.setCenter(pts[0]);
      map.setZoom(14);
    } else map.fitBounds(b, 56);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sig]);
  return null;
}

export default function MapView(props: {
  items: Item[];
  categories: Category[];
  selected: string[];
  routes: MapRoute[];
  base: Base | null;
  focusId: string | null;
  onToggle: (id: string) => void;
  onFocus: (id: string | null) => void;
  center: { lat: number; lng: number };
}) {
  const { items, categories, selected, routes, base, focusId, onToggle, onFocus } = props;
  const color = useMemo(() => Object.fromEntries(categories.map((c) => [c.id, c.color])), [categories]);
  const order = useMemo(() => {
    const m: Record<string, { n: number; color: string }> = {};
    routes.forEach((r) => r.order.forEach((id, i) => (m[id] = { n: i + 1, color: r.color })));
    return m;
  }, [routes]);
  const [hover, setHover] = useState<string | null>(null);
  const valid = items.filter((x) => isFinite(x.lat) && isFinite(x.lng) && (x.lat || x.lng));
  const fitPts = routes.length
    ? valid.filter((x) => order[x.id]).concat(base ? [base as any] : [])
    : valid;
  const fitSig = routes.map((r) => r.date).join(",") + "|" + valid.length + "|" + (routes.length ? "r" : "a");
  const focus = valid.find((x) => x.id === focusId) || null;

  if (!KEY)
    return (
      <div className="card" style={{ height: "100%", minHeight: 320, padding: 20, display: "flex", flexDirection: "column", gap: 8, justifyContent: "center" }}>
        <b>地图还没有配置</b>
        <p className="mute small" style={{ margin: 0 }}>
          在部署设置里填写环境变量 NEXT_PUBLIC_GOOGLE_MAPS_API_KEY 后，这里会显示 Google 地图、所有推荐地点和每天的路线。现在可以先在列表里点“在 Google 地图打开”查看位置。
        </p>
      </div>
    );

  return (
    <APIProvider apiKey={KEY} language="zh-CN" libraries={["geometry"]}>
      <Map
        mapId={MAP_ID}
        defaultCenter={props.center}
        defaultZoom={12}
        gestureHandling="greedy"
        clickableIcons={false}
        style={{ width: "100%", height: "100%", borderRadius: 14, overflow: "hidden" }}
        onClick={() => onFocus(null)}
      >
        <Fit pts={fitPts} sig={fitSig} />
        {routes.map((r) =>
          r.polylines.filter(Boolean).map((p, i) => (
            <Polyline key={r.date + i} encodedPath={p} strokeColor={r.color} strokeOpacity={0.9} strokeWeight={5} />
          )),
        )}
        {base && (
          <AdvancedMarker position={base} title={"住处：" + base.name} zIndex={5}>
            <div style={{ background: "#15171c", color: "#fff", borderRadius: 8, padding: "3px 8px", fontSize: 13, fontWeight: 700, boxShadow: "0 2px 6px rgba(0,0,0,.3)" }}>住</div>
          </AdvancedMarker>
        )}
        {valid.map((x) => {
          const on = selected.includes(x.id);
          const o = order[x.id];
          const c = color[x.category] || "#57606a";
          const dim = routes.length > 0 && !o;
          const size = o ? 28 : on ? 20 : 14;
          return (
            <AdvancedMarker
              key={x.id}
              position={{ lat: x.lat, lng: x.lng }}
              title={x.name}
              zIndex={o ? 4 : on ? 3 : 1}
              onClick={() => onFocus(x.id)}
              onMouseEnter={() => setHover(x.id)}
              onMouseLeave={() => setHover(null)}
            >
              <div
                style={{
                  width: size,
                  height: size,
                  borderRadius: 99,
                  background: on || o ? (o ? o.color : c) : "#fff",
                  border: `3px solid ${o ? "#fff" : c}`,
                  boxShadow: "0 1px 4px rgba(0,0,0,.35)",
                  color: "#fff",
                  fontSize: 13,
                  fontWeight: 700,
                  display: "grid",
                  placeItems: "center",
                  opacity: dim ? 0.45 : 1,
                  transform: hover === x.id ? "scale(1.2)" : "none",
                }}
              >
                {o ? o.n : ""}
              </div>
            </AdvancedMarker>
          );
        })}
        {focus && (
          <InfoWindow position={{ lat: focus.lat, lng: focus.lng }} onCloseClick={() => onFocus(null)} pixelOffset={[0, -14]} headerDisabled>
            <div style={{ maxWidth: 260, color: "#15171c", fontSize: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              <b style={{ fontSize: 15 }}>{focus.name}</b>
              {focus.localName && <span style={{ color: "#6b6f78", fontSize: 12 }}>{focus.localName}</span>}
              <span>{focus.why}</span>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button className="btn sm" style={{ background: "#15171c", color: "#fff", borderColor: "#15171c" }} onClick={() => onToggle(focus.id)}>
                  {selected.includes(focus.id) ? "取消选择" : "选这个"}
                </button>
                <button className="btn sm" style={{ background: "#fff", color: "#15171c" }} onClick={() => onFocus(null)}>关闭</button>
              </div>
            </div>
          </InfoWindow>
        )}
      </Map>
    </APIProvider>
  );
}
