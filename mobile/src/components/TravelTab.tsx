// 交通住宿 tab: flights / trains there and back, and where to stay.
import { useState } from "react";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KEYS } from "../lib/config";
import { bookingLinks, hotelLinks, searchTravel } from "../lib/travel";
import type { Destination, TravelLeg, TravelOption } from "../lib/types";
import { md } from "../lib/util";
import { useApp } from "../state";
import { Badge, Btn, Card, Field, Seg, s } from "../ui/kit";
import { C } from "../ui/theme";

const ICON: Record<string, string> = { flight: "✈️", train: "🚄", bus: "🚌", drive: "🚗" };

function Leg({ l }: { l: TravelLeg }) {
  return (
    <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
      <Text style={{ width: 22 }}>{ICON[l.kind] || "•"}</Text>
      <View style={{ flex: 1 }}>
        <Text style={[s.body, { fontWeight: "600" }]}>
          {l.depart} {l.from} → {l.arrive} {l.to}
        </Text>
        <Text style={s.small}>{[l.date && md(l.date), [l.carrier, l.number].filter(Boolean).join(" "), l.duration, l.stops ? `经停 ${l.stops} 次` : ""].filter(Boolean).join(" · ")}</Text>
      </View>
    </View>
  );
}

export default function TravelTab({ d, onPlan }: { d: Destination; onPlan: () => void }) {
  const { aiKey, jobs, runJob, clearJob, cancelJob, patch, region } = useApp();
  const ins = useSafeAreaInsets();
  const t = d.travel;
  const [origin, setOrigin] = useState(t?.origin || d.brief.origin || "");
  const [adults, setAdults] = useState(String(t?.adults || d.brief.adults || 2));
  const job = jobs[`travel:${d.id}`];
  const working = job && !job.error ? job : null;
  const start = d.selection.start;
  const end = d.selection.end;

  function go() {
    if (!origin.trim()) return Alert.alert("从哪里出发？", "填上出发城市，才能查机票和火车。");
    clearJob(`travel:${d.id}`);
    runJob({
      id: `travel:${d.id}`,
      label: "查交通住宿",
      url: `/trip/${d.id}`,
      run: (progress, signal) =>
        searchTravel(aiKey, d, { origin: origin.trim(), adults: Number(adults) || 2, start, end, market: (region?.country || "").length === 2 ? region!.country : "US", onProgress: progress, signal }),
      onDone: (travel) => {
        patch(d.id, (cur) => ({ travel: { ...travel, chosen: travel.options[0]?.id }, brief: { ...cur.brief, origin: origin.trim(), adults: Number(adults) || 2 } }));
        return { title: "交通和住宿查好了", body: `${d.title}：${travel.options.length} 个交通方案，${travel.hotels.length} 家酒店。`, url: `/trip/${d.id}` };
      },
    });
  }

  async function book(o: TravelOption) {
    if (o.ignavId && KEYS.ignav) {
      try {
        const links = await bookingLinks(o.ignavId);
        if (links.length) return Linking.openURL(links[0].url);
      } catch {}
    }
    const l = t?.links[0];
    if (l) Linking.openURL(l.url);
  }

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 40 + ins.bottom, gap: 12 }} keyboardShouldPersistTaps="handled">
      <Card style={{ gap: 10 }}>
        <Text style={s.h2}>大交通和住宿</Text>
        <Text style={s.small}>
          {md(start)} 去 · {md(end)} 回（日期在“日程”里改）。{KEYS.ignav ? "机票是实时价格。" : "机票和火车是 AI 联网查到的参考班次，订之前用下面的链接确认实时价格和余票。"}
        </Text>
        <Field label="从哪里出发" value={origin} onChangeText={setOrigin} placeholder="比如：蒙特利尔、上海" />
        <View style={{ gap: 4 }}>
          <Text style={s.small}>几个人</Text>
          <Seg value={adults} options={[["1", "1 人"], ["2", "2 人"], ["3", "3 人"], ["4", "4 人"]]} onChange={setAdults} />
        </View>
        <Btn title={t ? "重新查" : "查交通和住宿"} kind="acc" onPress={go} busy={!!working} />
        {working ? (
          <View style={{ gap: 4 }}>
            <Text style={s.small}>{working.status}（可以离开 App，查好了会通知你）</Text>
            {working.searches.slice(-3).map((q, i) => (
              <Text key={i} style={s.small}>🔍 {q}</Text>
            ))}
            <Btn small title="停止" onPress={() => cancelJob(`travel:${d.id}`)} />
          </View>
        ) : null}
        {job?.error ? <Text style={{ color: C.bad }}>{job.error}</Text> : null}
      </Card>

      {t ? (
        <>
          {t.notes ? <Text style={s.body}>{t.notes}</Text> : null}
          <Text style={[s.h2, { marginTop: 4 }]}>怎么去、怎么回</Text>
          {t.options.length === 0 ? <Text style={s.small}>没有查到可靠的班次，请用下面的链接直接查。</Text> : null}
          {t.options.map((o) => {
            const on = t.chosen === o.id;
            return (
              <Card key={o.id} style={[{ gap: 8 }, on && { borderColor: C.ink, borderWidth: 2 }]}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Text style={[s.body, { fontWeight: "700" }]}>{ICON[o.mode]} {o.title}</Text>
                  <Badge text={o.source === "live" ? "实时价格" : "参考"} color={o.source === "live" ? C.ok : C.mute} />
                  {on ? <Badge text="已选" /> : null}
                </View>
                {o.outbound.length ? <Text style={s.small}>去程</Text> : null}
                {o.outbound.map((l, i) => <Leg key={"o" + i} l={l} />)}
                {o.inbound.length ? <Text style={s.small}>回程</Text> : null}
                {o.inbound.map((l, i) => <Leg key={"i" + i} l={l} />)}
                {o.price ? <Text style={[s.body, { fontWeight: "700" }]}>{o.price}</Text> : null}
                {o.note ? <Text style={s.small}>{o.note}</Text> : null}
                {o.observedAt ? <Text style={s.small}>价格查询于 {new Date(o.observedAt).toLocaleString("zh-CN")}，以订票页面为准</Text> : null}
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  <Btn small kind={on ? "plain" : "pri"} title={on ? "已选这个" : "选这个"} onPress={() => patch(d.id, (cur) => ({ travel: cur.travel ? { ...cur.travel, chosen: o.id } : cur.travel }))} />
                  <Btn small title={o.source === "live" ? "去订票" : "查实时价格"} onPress={() => book(o)} />
                </View>
              </Card>
            );
          })}
          {t.chosen ? (
            <Card style={{ gap: 6, backgroundColor: C.soft }}>
              <Text style={s.body}>排日程时会按你选的班次安排第一天和最后一天（到达之后才开始玩、离开前留够去机场/车站的时间）。</Text>
              <Btn small kind="pri" title="去排日程" onPress={onPlan} />
            </Card>
          ) : null}

          <Text style={[s.h2, { marginTop: 4 }]}>住在哪里</Text>
          {t.hotels.map((h) => {
            const isBase = d.selection.base?.name === h.name;
            return (
              <Card key={h.id} style={[{ gap: 6 }, isBase && { borderColor: C.ink, borderWidth: 2 }]}>
                <Text style={[s.body, { fontWeight: "700" }]}>
                  {h.name} {h.localName && h.localName !== h.name ? <Text style={s.small}>{h.localName}</Text> : null}
                </Text>
                <Text style={s.small}>{[h.area, h.pricePerNight, h.rating ? `${h.ratingSource === "amap" ? "高德" : "Google"} ${h.rating.toFixed(1)}★` : ""].filter(Boolean).join(" · ")}</Text>
                <Text style={s.body}>{h.why}</Text>
                <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                  <Btn small kind={isBase ? "plain" : "pri"} title={isBase ? "已设为住处" : "设为住处"} onPress={() => patch(d.id, (cur) => ({ selection: { ...cur.selection, base: { name: h.name, lat: h.lat, lng: h.lng, address: h.address || h.area } } }))} />
                  {hotelLinks(h, d.brief, t).map((l) => (
                    <Btn small key={l.label} title={l.label} onPress={() => Linking.openURL(l.url)} />
                  ))}
                  {h.mapsUrl ? <Btn small title="地图" onPress={() => Linking.openURL(h.mapsUrl!)} /> : null}
                </View>
              </Card>
            );
          })}

          <Text style={[s.h2, { marginTop: 4 }]}>用这些网站查实时价格和余票</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {t.links.map((l) => (
              <Pressable key={l.label} onPress={() => Linking.openURL(l.url)} style={{ paddingHorizontal: 12, minHeight: 36, justifyContent: "center", borderRadius: 99, backgroundColor: C.soft }}>
                <Text style={{ fontSize: 14, fontWeight: "600", color: C.ink }}>{l.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.small}>链接已经带上出发地、目的地、日期和人数。</Text>
        </>
      ) : null}
    </ScrollView>
  );
}
