// One destination: recommendations, map, and the itinerary planner.
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import * as Clipboard from "expo-clipboard";
import { router, useLocalSearchParams } from "expo-router";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Linking, Modal, Platform, Pressable, ScrollView, Switch, Text, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Thumb from "../../components/Thumb";
import TravelSection from "../../components/TravelSection";
import TripMap, { type MapRoute } from "../../components/TripMap";
import { travelExtra } from "../../lib/travel";
import { makeSignal } from "../../lib/ai";
import { modeLabel } from "../../lib/geo";
import { iconFor } from "../../lib/icons";
import { isEnded, linksFor, openLink, priceLabel, ratingLabel } from "../../lib/links";
import { exportPdf, planHtml, recsHtml } from "../../lib/pdf";
import { planRoutes } from "../../lib/pipeline";
import { swapStop } from "../../lib/now";
import { km } from "../../lib/geo";
import { isMainland, searchPlace } from "../../lib/places";
import { buildTimeline, CAPS, type TLDay } from "../../lib/timeline";
import type { Brief, Destination, Item } from "../../lib/types";
import { dateRange, dur, hm, md, ymd } from "../../lib/util";
import { useApp } from "../../state";
import { Badge, Btn, Card, Chip, Field, Seg, s } from "../../ui/kit";
import { C, DAYC, TONE } from "../../ui/theme";

const TOD: Record<string, string> = { morning: "上午", daytime: "白天", evening: "晚上", lunch: "午餐", dinner: "晚餐", anytime: "随时" };
const WDN = "日一二三四五六";
const VERDICT: Record<string, string> = { 很轻松: C.ok, 刚刚好: C.ok, 有点赶: C.warn, 太满了: C.bad };

export default function Trip() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { list, upsert, remove, mapProvider } = useApp();
  const d = list.find((x) => x.id === id);
  const ins = useSafeAreaInsets();
  const isNow = list.find((x) => x.id === id)?.kind === "now";
  const [tab, setTab] = useState<"list" | "plan">(isNow ? "plan" : "list");
  const [focus, setFocus] = useState<string | null>(null);
  // A pin tapped on the map: scroll the list to that place.
  const [scrollTo, setScrollTo] = useState<{ id: string; n: number } | null>(null);
  const { height } = useWindowDimensions();
  const [dayView, setDayView] = useState("all");
  const [pdfBusy, setPdfBusy] = useState(false);

  if (!d) {
    return (
      <View style={{ flex: 1, paddingTop: ins.top + 20, padding: 18, gap: 12 }}>
        <Text style={s.body}>找不到这个目的地。</Text>
        <Btn title="返回" onPress={() => router.back()} />
      </View>
    );
  }
  const set = (patch: Partial<Destination>) => upsert({ ...d, ...patch, updatedAt: Date.now() });
  const toggle = (iid: string) => {
    const ids = d.selection.ids.includes(iid) ? d.selection.ids.filter((x) => x !== iid) : [...d.selection.ids, iid];
    set({ selection: { ...d.selection, ids } });
  };

  async function pdf(kind: "recs" | "plan") {
    if (!d) return;
    setPdfBusy(true);
    try {
      await exportPdf(kind === "plan" ? await planHtml(d) : await recsHtml(d), `${d.title} ${kind === "plan" ? "行程" : "推荐清单"}`);
    } catch (e: any) {
      Alert.alert("导出失败", String(e?.message || e));
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <View style={{ flex: 1, paddingTop: ins.top }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 8, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Btn small title="‹" onPress={() => router.back()} />
          <Text style={[s.h1, { flex: 1, fontSize: 24 }]} numberOfLines={1}>{d.title}</Text>
          <Btn small title={pdfBusy ? "导出中…" : "导出 PDF"} disabled={pdfBusy} onPress={() =>
            Alert.alert("导出 PDF", "选择要导出的内容", [
              { text: "推荐清单", onPress: () => pdf("recs") },
              ...(d.plan ? [{ text: "日程", onPress: () => pdf("plan") }] : []),
              { text: "取消", style: "cancel" as const },
            ])} />
          <Btn small title="删除" onPress={() =>
            Alert.alert(`删除“${d.title}”？`, "删除后无法恢复。", [
              { text: "取消", style: "cancel" },
              { text: "删除", style: "destructive", onPress: () => { remove(d.id); router.back(); } },
            ])} />
        </View>
        <Seg
          value={tab}
          options={isNow ? [["plan", "路线"], ["list", `地图和地点 ${d.items.length}`]] : [["list", `推荐和地图 ${d.selection.ids.length ? "✓" + d.selection.ids.length : d.items.length}`], ["plan", "日程"]]}
          onChange={setTab}
        />
      </View>
      <View style={{ flex: 1, marginTop: 8 }}>
        {tab === "list" && (
          <View style={{ flex: 1 }}>
            {/* The map stays in the top part; the list below scrolls on its own. */}
            <View style={{ height: Math.round(height * 0.4), borderBottomWidth: 1, borderColor: C.line }}>
              <MapTab
                d={d}
                provider={mapProvider}
                focus={focus}
                setFocus={(iid) => {
                  setFocus(iid);
                  if (iid) setScrollTo((s0) => ({ id: iid, n: (s0?.n || 0) + 1 }));
                }}
                toggle={toggle}
                dayView={dayView}
                setDayView={setDayView}
              />
            </View>
            <Recs d={d} set={set} toggle={toggle} focus={focus} scrollTo={scrollTo} onShow={setFocus} />
          </View>
        )}
        {tab === "plan" && <PlanTab d={d} set={set} onShowDay={(date) => { setDayView(date); setTab("list"); }} onPdf={() => pdf("plan")} />}
      </View>
    </View>
  );
}

// ------------------------------------------------------------------ recommendations
const ItemCard = memo(function ItemCard(p: { x: Item; on: boolean; focused?: boolean; color: string; catName: string; icon: string; brief: Brief; onToggle: () => void; onShow: () => void }) {
  const { x } = p;
  const [open, setOpen] = useState(false);
  const meta = [
    p.catName,
    `约 ${dur(x.durationHours)}`,
    TOD[x.timeOfDay],
    x.isDayTrip ? `单程约 ${dur(x.travelHoursFromCenter)}` : "",
    x.availableFrom || x.availableTo ? `开放 ${x.availableFrom || "…"} 至 ${x.availableTo || "…"}` : "",
    x.closedWeekdays.length ? `周${x.closedWeekdays.map((w) => WDN[w]).join("")}休息` : "",
    x.located === "ai" ? "位置为估算" : "",
  ].filter(Boolean);
  const rows = [
    ["是什么", x.details.what],
    ["怎么玩", x.details.how],
    ["时间", x.details.when],
    ["费用", x.details.cost],
    ["交通", x.details.transport],
    ["贴士", x.details.tips],
    ["预约", x.booking],
    ["地址", x.address],
  ].filter(([, v]) => v);
  return (
    <Card style={[{ flexDirection: "row", gap: 12, padding: 12 }, p.on && { borderColor: C.ink }, p.focused && { borderColor: C.accent, borderWidth: 2 }]}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: p.on }}
        accessibilityLabel={(p.on ? "取消选择 " : "选择 ") + x.name}
        onPress={p.onToggle}
        hitSlop={8}
        style={{ width: 28, height: 28, borderRadius: 8, borderWidth: 2, borderColor: p.color, backgroundColor: p.on ? p.color : C.panel, alignItems: "center", justifyContent: "center", marginTop: 2 }}>
        {p.on ? <Text style={{ color: "#fff", fontWeight: "700" }}>✓</Text> : null}
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <Pressable onPress={p.onShow} style={{ flexDirection: "row", gap: 10 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={[s.body, { fontWeight: "700", fontSize: 16 }]}>
              {x.name} {x.localName ? <Text style={s.small}>{x.localName}</Text> : null}
            </Text>
            <Text style={s.body}>{x.why}</Text>
          </View>
          <Thumb x={x} color={p.color} icon={p.icon} />
        </Pressable>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
          {priceLabel(x, p.brief.currency) ? <Text style={[s.small, { color: C.ink }]}>{priceLabel(x, p.brief.currency)}</Text> : null}
          {x.googlePrice ? <Text style={s.small}>参考价位 {x.googlePrice}</Text> : null}
          {x.rating ? <Text style={[s.small, { color: C.ink, fontWeight: "600" }]}>{ratingLabel(x)}</Text> : null}
          {x.booking ? <Badge text="需预约" /> : null}
          {isEnded(x) ? <Badge text="已结束" color={C.bad} /> : null}
          {x.status === "CLOSED_TEMPORARILY" ? <Badge text="暂停营业" color={C.warn} /> : null}
        </View>
        <Text style={s.small}>{meta.join(" · ")}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 }}>
          {linksFor(x, p.brief).map((l) => (
            <Pressable key={l.label} onPress={() => openLink(l)} style={{ paddingHorizontal: 10, minHeight: 32, justifyContent: "center", borderRadius: 99, backgroundColor: l.label === "小红书" ? "#FF2442" : C.soft }}>
              <Text style={{ fontSize: 13, color: l.label === "小红书" ? "#fff" : C.ink, fontWeight: "600" }}>{l.label}</Text>
            </Pressable>
          ))}
        </View>
        <Pressable onPress={() => setOpen(!open)} style={{ minHeight: 32, justifyContent: "center" }}>
          <Text style={{ color: C.link, fontSize: 14 }}>{open ? "收起详细介绍" : "详细介绍"}</Text>
        </Pressable>
        {open &&
          rows.map(([k, v]) => (
            <View key={k} style={{ flexDirection: "row", gap: 8 }}>
              <Text style={[s.small, { width: 44 }]}>{k}</Text>
              <Text style={[s.body, { flex: 1, fontSize: 14 }]}>{v}</Text>
            </View>
          ))}
      </View>
    </Card>
  );
});

function Recs({ d, set, toggle, onShow, focus, scrollTo }: { d: Destination; set: (p: Partial<Destination>) => void; toggle: (id: string) => void; onShow: (id: string) => void; focus: string | null; scrollTo: { id: string; n: number } | null }) {
  const listRef = useRef<FlatList<Item>>(null);
  const { aiKey, jobs, startTask, clearJob, patch } = useApp();
  const ins = useSafeAreaInsets();
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const [showEnded, setShowEnded] = useState(false);
  const [more, setMore] = useState("");
  const catBy = useMemo(() => Object.fromEntries(d.categories.map((c) => [c.id, c])), [d.categories]);
  const sel = d.selection.ids;
  const endedN = d.items.filter((x) => isEnded(x)).length;
  const shown = d.items.filter(
    (x) =>
      (showEnded || !isEnded(x) || sel.includes(x.id)) &&
      (cat === "all" || (cat === "sel" ? sel.includes(x.id) : x.category === cat)) &&
      (!q || (x.name + x.localName + x.why + x.area + x.details.what).toLowerCase().includes(q.toLowerCase())),
  );

  useEffect(() => {
    if (!scrollTo) return;
    const i = shown.findIndex((x) => x.id === scrollTo.id);
    if (i >= 0) listRef.current?.scrollToIndex({ index: i, animated: true, viewPosition: 0 });
  }, [scrollTo]);

  const moreJob = jobs[`more:${d.id}`];
  const busy = moreJob && !moreJob.error ? moreJob.searches.length ? "搜索：" + moreJob.searches[moreJob.searches.length - 1] : moreJob.status : "";
  function addMore() {
    clearJob(`more:${d.id}`);
    startTask({
      id: `more:${d.id}`,
      label: "补充推荐",
      url: `/trip/${d.id}`,
      input: { kind: "more", destId: d.id, title: d.title, brief: d.brief, exclude: d.items.map((x) => x.name), focus: more },
    });
    setMore("");
  }

  return (
    <FlatList
      ref={listRef}
      style={{ flex: 1 }}
      data={shown}
      keyExtractor={(x) => x.id}
      onScrollToIndexFailed={(e) => {
        listRef.current?.scrollToOffset({ offset: e.averageItemLength * e.index, animated: false });
        setTimeout(() => listRef.current?.scrollToIndex({ index: e.index, animated: true, viewPosition: 0 }), 300);
      }}
      initialNumToRender={8}
      windowSize={7}
      contentContainerStyle={{ padding: 14, paddingBottom: 40 + ins.bottom, gap: 10 }}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 2 }}>
          {d.intro ? <Text style={s.body}>{d.intro}</Text> : null}
          <Field value={q} onChangeText={setQ} placeholder="搜索推荐" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            <Chip label={`全部 ${d.items.length}`} on={cat === "all"} onPress={() => setCat("all")} />
            {d.categories.map((c) => (
              <Chip key={c.id} color={c.color} label={`${iconFor(c)} ${c.name} ${d.items.filter((x) => x.category === c.id).length}`} on={cat === c.id} onPress={() => setCat(c.id)} />
            ))}
            <Chip label={`已选 ${sel.length}`} on={cat === "sel"} onPress={() => setCat("sel")} />
            {endedN > 0 ? <Chip label={`显示已结束 ${endedN}`} on={showEnded} onPress={() => setShowEnded(!showEnded)} /> : null}
          </ScrollView>
          {d.filterNote ? <Text style={s.small}>{d.filterNote}。</Text> : null}
        </View>
      }
      renderItem={({ item: x }) => (
        <ItemCard
          x={x}
          on={sel.includes(x.id)}
          focused={focus === x.id}
          color={catBy[x.category]?.color || "#57606a"}
          catName={catBy[x.category]?.name || ""}
          icon={iconFor(catBy[x.category], x)}
          brief={d.brief}
          onToggle={() => toggle(x.id)}
          onShow={() => onShow(x.id)}
        />
      )}
      ListFooterComponent={
        <View style={{ gap: 10, marginTop: 6 }}>
          <Card style={{ gap: 8 }}>
            <Text style={[s.body, { fontWeight: "600" }]}>还想要更多推荐？</Text>
            <Field value={more} onChangeText={setMore} placeholder="比如：更多小众咖啡馆、适合雨天的地方" />
            <Btn title="补充推荐" onPress={addMore} busy={!!busy} />
            {busy ? <Text style={s.small}>{busy}（可以离开这个页面，好了会通知你）</Text> : null}
            {moreJob?.error ? <Text style={{ color: C.bad }}>{moreJob.error}</Text> : null}
          </Card>
          {d.sources.length > 0 && (
            <Card style={{ gap: 6 }}>
              <Text style={[s.body, { fontWeight: "600" }]}>信息来源（{d.sources.length}）</Text>
              {d.sources.map((src) => (
                <Pressable key={src.url} onPress={() => Linking.openURL(src.url)}>
                  <Text style={{ color: C.link, fontSize: 14 }} numberOfLines={1}>{src.title || src.url}</Text>
                </Pressable>
              ))}
            </Card>
          )}
        </View>
      }
    />
  );
}

// ------------------------------------------------------------------ map
function useTimeline(d: Destination) {
  const byId = useMemo(() => Object.fromEntries(d.items.map((x) => [x.id, x])), [d.items]);
  const sel = d.selection;
  const timeline = useMemo(() => (d.plan ? buildTimeline(d.plan, byId, d.routes || {}, sel.base, sel.pace, sel.mode, sel.noReturn) : []), [d.plan, byId, d.routes, sel.base, sel.pace, sel.mode, sel.noReturn]);
  return { byId, timeline };
}

function MapTab(p: { d: Destination; provider: "google" | "amap"; focus: string | null; setFocus: (id: string | null) => void; toggle: (id: string) => void; dayView: string; setDayView: (v: string) => void }) {
  const { d } = p;
  const { timeline } = useTimeline(d);
  const routes: MapRoute[] = timeline
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => t.stops.length && (p.dayView === "all" || p.dayView === t.date))
    .map(({ t, i }) => ({ date: t.date, color: DAYC[i % DAYC.length], polylines: d.routes?.[t.date]?.polylines || [], order: t.stops.map((x) => x.item.id) }));
  return (
    <View style={{ flex: 1 }}>
      {timeline.some((t) => t.stops.length) ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 14, paddingBottom: 8 }}>
          <Chip label="所有天" on={p.dayView === "all"} onPress={() => p.setDayView("all")} />
          {timeline.map((t, i) => (t.stops.length ? <Chip key={t.date} color={DAYC[i % DAYC.length]} label={md(t.date)} on={p.dayView === t.date} onPress={() => p.setDayView(t.date)} /> : null))}
        </ScrollView>
      ) : null}
      <TripMap
        provider={p.provider}
        items={d.items.filter((x) => !isEnded(x) || d.selection.ids.includes(x.id))}
        categories={d.categories}
        selected={d.selection.ids}
        routes={routes}
        base={d.selection.base}
        baseLabel={d.selection.noReturn ? "我" : "住"}
        focusId={p.focus}
        center={{ lat: d.brief.centerLat, lng: d.brief.centerLng }}
        onToggle={p.toggle}
        onFocus={p.setFocus}
      />
    </View>
  );
}

// ------------------------------------------------------------------ planner + schedule
function DateBtn({ value, onChange, min }: { value: string; onChange: (v: string) => void; min?: string }) {
  const [open, setOpen] = useState(false);
  const date = new Date(value + "T12:00:00");
  if (Platform.OS === "web") return <Field value={value} onChangeText={onChange} placeholder="YYYY-MM-DD" style={{ minWidth: 130 }} />;
  const pick = () => {
    if (Platform.OS === "android")
      DateTimePickerAndroid.open({ value: date, mode: "date", minimumDate: min ? new Date(min + "T12:00:00") : undefined, onChange: (_, dt) => dt && onChange(ymd(dt)) });
    else setOpen(true);
  };
  return (
    <View>
      <Btn small title={md(value)} onPress={pick} />
      {open && Platform.OS === "ios" ? <DateTimePicker value={date} mode="date" onChange={(_, dt) => (setOpen(false), dt && onChange(ymd(dt)))} /> : null}
    </View>
  );
}

function PlanTab({ d, set, onShowDay, onPdf }: { d: Destination; set: (p: Partial<Destination>) => void; onShowDay: (date: string) => void; onPdf: () => void }) {
  const { aiKey, jobs, startTask, clearJob, cancelJob, patch } = useApp();
  const ins = useSafeAreaInsets();
  const sel = d.selection;
  const setSel = (patch: Partial<Destination["selection"]>) => set({ selection: { ...sel, ...patch } });
  const { byId, timeline } = useTimeline(d);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [baseQ, setBaseQ] = useState(sel.base?.name || "");
  const sig = useRef<ReturnType<typeof makeSignal> | null>(null);
  const dates = dateRange(sel.start, sel.end);
  const mainland = isMainland(d.brief);
  const totalCost = sel.ids.reduce((a, id) => a + (byId[id]?.costPerPerson || 0), 0);

  const planJob = jobs[`plan:${d.id}`];
  const planning = planJob && !planJob.error ? planJob.status : "";
  function plan() {
    if (!sel.ids.length || !dates.length) return;
    clearJob(`plan:${d.id}`);
    const items = sel.ids.map((x) => byId[x]).filter(Boolean);
    startTask({
      id: `plan:${d.id}`,
      label: "规划日程",
      url: `/trip/${d.id}`,
      input: {
        kind: "plan",
        destId: d.id,
        title: d.title,
        brief: d.brief,
        items,
        all: d.items,
        dates,
        pace: sel.pace,
        mode: sel.mode,
        base: sel.base,
        extra: sel.extra + travelExtra(d),
        optimize: sel.optimize,
        noReturn: sel.noReturn,
      },
    });
  }
  async function reroute() {
    if (!d.plan) return;
    setBusy("正在计算真实路线…");
    try {
      set({ routes: await planRoutes(d.plan, d.items, sel.base, sel.mode, sel.optimize, d.brief, sel.noReturn) });
    } finally {
      setBusy("");
    }
  }
  async function findBase() {
    const t = baseQ.trim();
    if (!t) return setSel({ base: null });
    setBusy("正在查找住处…");
    try {
      const h = await searchPlace(`${t} ${d.brief.destination}`, { mainland, city: d.brief.destination, bias: { lat: d.brief.centerLat, lng: d.brief.centerLng } });
      if (h) setSel({ base: { name: t, lat: h.lat, lng: h.lng, address: h.address } });
      else setErr("没找到这个地方，换个写法试试（比如酒店全名）。");
    } finally {
      setBusy("");
    }
  }
  function navUrl(t: TLDay) {
    const pts = (t.startPoint ? [t.startPoint] : []).concat(t.stops.map((x) => ({ lat: x.item.lat, lng: x.item.lng, name: x.item.name })));
    if (t.legBack && sel.base) pts.push({ ...sel.base });
    if (pts.length < 2) return "";
    const a = pts[0], b = pts[pts.length - 1];
    if (mainland) {
      const via = pts.slice(1, -1).slice(0, 16).map((x) => `${x.lng},${x.lat},${encodeURIComponent(x.name || "")}`).join("|");
      return `https://uri.amap.com/navigation?from=${a.lng},${a.lat},${encodeURIComponent(a.name || "起点")}&to=${b.lng},${b.lat},${encodeURIComponent(b.name || "终点")}${via ? `&via=${via}` : ""}&mode=${sel.mode === "drive" ? "car" : "bus"}&callnative=1`;
    }
    const f = (x: { lat: number; lng: number }) => `${x.lat},${x.lng}`;
    return `https://www.google.com/maps/dir/?api=1&origin=${f(a)}&destination=${f(b)}&waypoints=${encodeURIComponent(pts.slice(1, -1).slice(0, 9).map(f).join("|"))}&travelmode=${sel.mode === "drive" ? "driving" : "transit"}`;
  }
  // Android alerts show at most 3 buttons, so alternatives are offered in a small sheet instead.
  const [swapFor, setSwapFor] = useState<string | null>(null);
  const alts = (fromId: string) => {
    const from = byId[fromId];
    return d.items
      .filter((x) => !sel.ids.includes(x.id))
      .sort((a, b) => (a.isFood === from?.isFood ? 0 : 1) - (b.isFood === from?.isFood ? 0 : 1) || km(from || a, a) - km(from || b, b))
      .slice(0, 5);
  };
  function swap(fromId: string) {
    if (!alts(fromId).length) return Alert.alert("没有备选了", "可以点“再来一套”重新生成。");
    setSwapFor(fromId);
  }
  async function doSwap(toId: string) {
    const fromId = swapFor;
    setSwapFor(null);
    if (!fromId) return;
    setBusy("正在重新计算路线…");
    try {
      set(await swapStop(d, fromId, toId));
    } finally {
      setBusy("");
    }
  }

  async function copyText() {
    const txt = timeline
      .filter((t) => t.stops.length)
      .map((t) => `${md(t.date)}${t.title ? " · " + t.title : ""}\n` + t.stops.map((x) => `  ${hm(x.start)}-${hm(x.end)} ${x.item.name}${x.note ? "（" + x.note + "）" : ""}`).join("\n"))
      .join("\n\n");
    await Clipboard.setStringAsync(`${d.title} 行程\n\n${txt}`);
    Alert.alert("已复制");
  }

  const used = timeline.filter((t) => t.stops.length);
  const late = used.flatMap((t) => t.stops.filter((x) => x.late > 0.25).map((x) => ({ t, x })));
  const travel = used.reduce((a, t) => a + t.travel, 0);
  const estimated = Object.values(d.routes || {}).some((r) => r.estimated);
  const booking = sel.ids.map((x) => byId[x]).filter((x) => x && (x.booking || x.bookingUrl));

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 + ins.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      {d.kind === "now" ? (
        <Card style={{ gap: 8 }}>
          <Text style={s.h2}>{d.plan?.days[0]?.title || "现在出发"}</Text>
          {d.intro ? <Text style={s.body}>{d.intro}</Text> : null}
          <Text style={s.small}>
            {md(sel.start)} · {d.now?.startLabel || ""}出发 · {d.now?.duration || ""} · {d.now?.move === "drive" ? "开车/打车" : d.now?.move === "walk" ? "步行" : "公共交通"}
          </Text>
          {d.now?.weather ? <Text style={s.small}>🌤 {d.now.weather}</Text> : null}
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {timeline[0] && navUrl(timeline[0]) ? <Btn small kind="pri" title={mainland ? "高德导航整条路线" : "Google 导航整条路线"} onPress={() => Linking.openURL(navUrl(timeline[0]))} /> : null}
            <Btn small title="再来一套" onPress={() => router.push("/now")} />
          </View>
          {busy ? <Text style={s.small}>{busy}</Text> : null}
        </Card>
      ) : (
      <>
      <TravelSection d={d} />
      <Card style={{ gap: 12 }}>
        <Text style={s.h2}>
          规划日程 <Text style={s.small}>已选 {sel.ids.length} 项{totalCost ? ` · 约 ${Math.round(totalCost)} ${d.brief.currency}/人` : ""}</Text>
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <DateBtn value={sel.start} onChange={(v) => setSel({ start: v, end: sel.end < v ? v : sel.end })} />
          <Text style={s.small}>至</Text>
          <DateBtn value={sel.end} min={sel.start} onChange={(v) => setSel({ end: v })} />
          <Text style={s.small}>{dates.length} 天</Text>
        </View>
        <Seg value={sel.pace} options={[["easy", "轻松"], ["mid", "适中"], ["fast", "紧凑"]]} onChange={(v) => setSel({ pace: v })} />
        <Seg value={sel.mode} options={[["transit", "公共交通"], ["drive", "自驾"]]} onChange={(v) => setSel({ mode: v })} />
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
          <View style={{ flex: 1 }}>
            <Field label="住在哪里（酒店名或地址，可不填）" value={baseQ} onChangeText={setBaseQ} onSubmitEditing={findBase} placeholder="比如：京都站附近的酒店名" />
          </View>
          <Btn title="定位" onPress={findBase} disabled={!!busy} />
        </View>
        {sel.base ? <Text style={s.small}>住处：{sel.base.name}（{sel.base.address}）</Text> : null}
        {travelExtra(d) ? <Text style={s.small}>会按上面选的交通安排第一天和最后一天。</Text> : null}
        <Field label="给 AI 的额外要求（可不填）" value={sel.extra} onChangeText={(v) => setSel({ extra: v })} placeholder="比如：第一天下午才到；晚餐想吃得好一点" maxLength={300} />
        {sel.mode === "drive" && !mainland ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Switch value={sel.optimize} onValueChange={(v) => setSel({ optimize: v })} />
            <Text style={[s.small, { flex: 1 }]}>让 Google 再优化每天的停靠顺序</Text>
          </View>
        ) : null}
        <Btn title={d.plan ? "重新规划" : "AI 规划日程"} kind="acc" onPress={plan} busy={!!planning || !!busy} disabled={!sel.ids.length || !dates.length} />
        {planning ? (
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <Text style={[s.small, { flex: 1 }]}>{planning}（可以离开 App，排好了会通知你）</Text>
            <Btn small title="停止" onPress={() => cancelJob(`plan:${d.id}`)} />
          </View>
        ) : busy ? <Text style={s.small}>{busy}</Text> : null}
        {planJob?.error ? <Text style={{ color: C.bad }}>{planJob.error}</Text> : null}
        {!sel.ids.length ? <Text style={s.small}>先在“推荐”里勾选想去的地方。</Text> : null}
        {err ? <Text style={{ color: C.bad }}>{err}</Text> : null}
      </Card>
      </>
      )}

      {d.plan ? (
        <>
          <Card style={{ gap: 10 }}>
            {d.kind === "now" ? (
              <Text style={s.small}>路上合计 {dur(travel)}{estimated ? "（部分路程为估算）" : ""}</Text>
            ) : (
            <View style={{ flexDirection: "row", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
              <Text style={{ fontSize: 32, fontWeight: "800", color: VERDICT[d.plan.verdict] || C.ink }}>{d.plan.verdict}</Text>
              <Text style={s.small}>{used.length} 天有安排 · 路上合计 {dur(travel)}{estimated ? "（部分路程为估算）" : ""}</Text>
            </View>
            )}
            <Text style={s.body}>{d.plan.summary}</Text>
            {d.kind !== "now" && used.map((t) => (
              <View key={t.date} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={[s.small, { width: 92 }]}>{md(t.date)}</Text>
                <View style={{ flex: 1, height: 10, borderRadius: 5, backgroundColor: C.soft, overflow: "hidden" }}>
                  <View style={{ width: `${Math.min(100, (t.load / t.cap) * 80)}%`, height: 10, backgroundColor: TONE[t.status.tone] }} />
                </View>
                <Text style={[s.small, { width: 64, textAlign: "right" }]}>{dur(t.load)}</Text>
              </View>
            ))}
            {used.filter((t) => t.status.tone === "bad").map((t) => (
              <Text key={"o" + t.date} style={{ color: C.bad, fontSize: 14 }}>{md(t.date)} 共约 {dur(t.load)}，超过你选的节奏（{CAPS[sel.pace]} 小时），建议移走一两项。</Text>
            ))}
            {late.map(({ t, x }) => (
              <Text key={"l" + x.item.id} style={{ color: C.warn, fontSize: 14 }}>{md(t.date)} 按实际路程，到“{x.item.name}”会晚约 {Math.round(x.late * 60)} 分钟，已顺延后面的时间。</Text>
            ))}
            {d.plan.warnings.map((w, i) => <Text key={"w" + i} style={s.body}>· {w}</Text>)}
            {d.plan.unplaced.map((u) => <Text key={"u" + u.id} style={{ color: C.bad, fontSize: 14 }}>没排进去：{byId[u.id]?.name || u.id}——{u.reason}</Text>)}
            {d.plan.tips.map((w, i) => <Text key={"t" + i} style={{ color: C.ok, fontSize: 14 }}>建议：{w}</Text>)}
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
              <Btn small kind="pri" title="导出日程 PDF" onPress={onPdf} />
              <Btn small title="复制文字版" onPress={copyText} />
              <Btn small title="重新计算路线" onPress={reroute} disabled={!!busy} />
            </View>
          </Card>

          {booking.length ? (
            <Card style={{ gap: 6 }}>
              <Text style={[s.body, { fontWeight: "600" }]}>需要提前预约 / 买票</Text>
              {booking.map((x) => (
                <Pressable key={x.id} onPress={() => x.bookingUrl && Linking.openURL(x.bookingUrl)}>
                  <Text style={[s.small, { color: x.bookingUrl ? C.link : C.ink }]}>{x.name}：{x.booking || "在线预订"}</Text>
                </Pressable>
              ))}
            </Card>
          ) : null}

          {timeline.map((t, i) =>
            !t.stops.length ? null : (
              <Card key={t.date} style={{ padding: 0, overflow: "hidden" }}>
                <View style={{ borderLeftWidth: 8, borderLeftColor: DAYC[i % DAYC.length], backgroundColor: C.soft, padding: 12, gap: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <Text style={[s.h2, { fontSize: 17 }]}>{md(t.date)}{t.title ? ` · ${t.title}` : ""}</Text>
                    <Badge text={`${t.status.label} · ${dur(t.load)}`} color={TONE[t.status.tone]} />
                  </View>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Btn small title="在地图上看" onPress={() => onShowDay(t.date)} />
                    {navUrl(t) ? <Btn small title={mainland ? "高德导航" : "Google 导航"} onPress={() => Linking.openURL(navUrl(t))} /> : null}
                  </View>
                </View>
                <View style={{ padding: 12, gap: 6 }}>
                  {t.startPoint ? <Text style={s.small}>从{t.startPoint.name || "住处"}出发</Text> : null}
                  {t.stops.map((x) => (
                    <View key={x.item.id} style={{ gap: 4 }}>
                      {x.legBefore && x.legBefore.minutes > 0 ? (
                        <Text style={[s.small, { marginLeft: 70 }]}>↓ {modeLabel[x.legBefore.mode]}约 {x.legBefore.minutes} 分钟 · {x.legBefore.km.toFixed(1)} km</Text>
                      ) : null}
                      <View style={{ flexDirection: "row", gap: 12 }}>
                        <View style={{ width: 58, alignItems: "flex-end" }}>
                          <Text style={{ fontSize: 20, fontWeight: "700", color: C.ink }}>{hm(x.start)}</Text>
                          <Text style={s.small}>{hm(x.end)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[s.body, { fontWeight: "700" }]}>{x.item.name}</Text>
                          {x.note ? <Text style={s.small}>{x.note}</Text> : null}
                          {x.late > 0.25 ? <Text style={{ color: C.warn, fontSize: 13 }}>比计划晚 {Math.round(x.late * 60)} 分钟</Text> : null}
                          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                            {linksFor(x.item, d.brief).slice(0, 2).map((l) => (
                              <Pressable key={l.label} onPress={() => openLink(l)} style={{ paddingHorizontal: 10, minHeight: 30, justifyContent: "center", borderRadius: 99, backgroundColor: l.label === "小红书" ? "#FF2442" : C.soft }}>
                                <Text style={{ fontSize: 12.5, color: l.label === "小红书" ? "#fff" : C.ink, fontWeight: "600" }}>{l.label}</Text>
                              </Pressable>
                            ))}
                            {d.kind === "now" ? (
                              <Pressable onPress={() => swap(x.item.id)} style={{ paddingHorizontal: 10, minHeight: 30, justifyContent: "center", borderRadius: 99, borderWidth: 1, borderColor: C.line }}>
                                <Text style={{ fontSize: 12.5, color: C.ink }}>换一个</Text>
                              </Pressable>
                            ) : null}
                          </View>
                        </View>
                      </View>
                    </View>
                  ))}
                  {t.legBack ? <Text style={[s.small, { marginLeft: 70 }]}>↓ 回住处：{modeLabel[t.legBack.mode]}约 {t.legBack.minutes} 分钟</Text> : null}
                  {t.overnight ? <Text style={s.small}>当晚住在 {t.overnight}</Text> : null}
                </View>
              </Card>
            ),
          )}
        </>
      ) : null}
      {busy && !d.plan ? <ActivityIndicator color={C.accent} /> : null}
      <Modal visible={!!swapFor} transparent animationType="slide" onRequestClose={() => setSwapFor(null)}>
        <Pressable style={{ flex: 1, backgroundColor: "#0006" }} onPress={() => setSwapFor(null)} />
        <View style={{ backgroundColor: C.panel, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 16, paddingBottom: 16 + ins.bottom, gap: 8 }}>
          <Text style={s.h2}>把“{swapFor ? byId[swapFor]?.name : ""}”换成</Text>
          {swapFor
            ? alts(swapFor).map((x) => (
                <Pressable key={x.id} onPress={() => doSwap(x.id)} style={{ paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line }}>
                  <Text style={[s.body, { fontWeight: "600" }]}>{x.name}</Text>
                  <Text style={s.small} numberOfLines={2}>{[priceLabel(x, d.brief.currency), ratingLabel(x), x.why].filter(Boolean).join(" · ")}</Text>
                </Pressable>
              ))
            : null}
          <Btn title="取消" onPress={() => setSwapFor(null)} />
        </View>
      </Modal>
    </ScrollView>
  );
}
