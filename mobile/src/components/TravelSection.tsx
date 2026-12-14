// 大交通和住宿, at the top of the 日程 tab: flights / trains there and back, and where to stay.
// Filled in automatically when the user said where they leave from and how they want to go.
import { useState } from "react";
import { Alert, Linking, Pressable, Text, View } from "react-native";
import { KEYS } from "../lib/config";
import { bookingLinks, hotelLinks } from "../lib/travel";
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

/** "12月20日 08:00 蒙特利尔 → 18:20 京都" for a list of legs. */
function summary(legs: TravelLeg[]) {
  if (!legs.length) return "";
  const a = legs[0], b = legs[legs.length - 1];
  return `${a.date ? md(a.date) + " " : ""}${a.depart} ${a.from} → ${b.arrive} ${b.to}${legs.length > 1 ? `（转 ${legs.length - 1} 次）` : ""}`;
}

const MODE_CN: Record<string, string> = { flight: "飞机", train: "火车", bus: "大巴", drive: "自驾" };

export default function TravelSection({ d }: { d: Destination }) {
  const { jobs, startTask, clearJob, cancelJob, patch, region } = useApp();
  const t = d.travel;
  const [origin, setOrigin] = useState(t?.origin || d.brief.origin || "");
  const [adults, setAdults] = useState(String(t?.adults || d.brief.adults || 2));
  const [edit, setEdit] = useState(!t);
  const [allOpts, setAllOpts] = useState(false);
  const [allHotels, setAllHotels] = useState(false);
  const [open, setOpen] = useState(false);
  const job = jobs[`travel:${d.id}`];
  const working = job && !job.error ? job : null;
  const start = d.selection.start;
  const end = d.selection.end;
  const stale = !!t && (t.start !== start || t.end !== end);

  function go() {
    if (!origin.trim()) return Alert.alert("从哪里出发？", "填上出发城市，才能查机票和火车。");
    clearJob(`travel:${d.id}`);
    setEdit(false);
    startTask({
      id: `travel:${d.id}`,
      label: "查交通住宿",
      url: `/trip/${d.id}`,
      input: {
        kind: "travel",
        destId: d.id,
        d,
        origin: origin.trim(),
        adults: Number(adults) || 2,
        start,
        end,
        market: (region?.country || "").length === 2 ? region!.country : "US",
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

  const chosen = t?.options.find((o) => o.id === t.chosen);
  const others = t ? t.options.filter((o) => o.id !== t.chosen) : [];
  const hotels = t ? (allHotels ? t.hotels : t.hotels.slice(0, 2)) : [];

  const option = (o: TravelOption) => {
    const on = t?.chosen === o.id;
    return (
      <View key={o.id} style={[{ gap: 6, padding: 12, borderRadius: 12, borderWidth: on ? 2 : 1, borderColor: on ? C.ink : C.line }]}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Text style={[s.body, { fontWeight: "700" }]}>{ICON[o.mode]} {o.title}</Text>
          <Badge text={o.source === "live" ? "实时价格" : "参考"} color={o.source === "live" ? C.ok : C.mute} />
        </View>
        {o.outbound.length ? <Text style={s.small}>去程</Text> : null}
        {o.outbound.map((l, i) => <Leg key={"o" + i} l={l} />)}
        {o.inbound.length ? <Text style={s.small}>回程</Text> : null}
        {o.inbound.map((l, i) => <Leg key={"i" + i} l={l} />)}
        {o.price ? <Text style={[s.body, { fontWeight: "700" }]}>{o.price}</Text> : null}
        {o.note ? <Text style={s.small}>{o.note}</Text> : null}
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          {!on ? <Btn small kind="pri" title="改选这个" onPress={() => { patch(d.id, (cur) => ({ travel: cur.travel ? { ...cur.travel, chosen: o.id } : cur.travel })); setAllOpts(false); }} /> : null}
          <Btn small title={o.source === "live" ? "去订票" : "查实时价格"} onPress={() => book(o)} />
        </View>
      </View>
    );
  };

  return (
    <Card style={{ gap: 10 }}>
      <Text style={s.h2}>大交通和住宿</Text>
      {t && !edit ? (
        <Text style={s.small}>
          从 {t.origin} 出发 · {t.adults} 人{d.brief.getThere ? ` · 想坐${d.brief.getThere}` : ""} · {md(t.start)} 去 {md(t.end)} 回{" "}
          <Text style={{ color: C.link }} onPress={() => setEdit(true)}>修改</Text>
        </Text>
      ) : (
        <View style={{ gap: 8 }}>
          <Text style={s.small}>
            {md(start)} 去 · {md(end)} 回（日期在下面改）。{KEYS.ignav ? "机票是实时价格。" : "班次和价格是 AI 联网查到的参考，订之前用链接确认。"}
          </Text>
          <Field label="从哪里出发" value={origin} onChangeText={setOrigin} placeholder="比如：蒙特利尔、上海" />
          <Seg value={adults} options={[["1", "1 人"], ["2", "2 人"], ["3", "3 人"], ["4", "4 人"]]} onChange={setAdults} />
          <Btn title={t ? "重新查" : "查交通和住宿"} kind="acc" onPress={go} busy={!!working} />
        </View>
      )}
      {stale && !working ? (
        <Pressable onPress={go}>
          <Text style={{ color: C.warn }}>日期改过了，点这里按新日期重新查交通。</Text>
        </Pressable>
      ) : null}
      {working ? (
        <View style={{ gap: 4 }}>
          <Text style={s.small}>{working.status}</Text>
          <Btn small title="停止" onPress={() => cancelJob(`travel:${d.id}`)} />
        </View>
      ) : null}
      {job?.error ? <Text style={{ color: C.bad }}>{job.error}</Text> : null}

      {t && !open ? (
        <Pressable onPress={() => setOpen(true)} style={{ gap: 4 }}>
          {chosen ? (
            <>
              <Text style={s.body}>
                {ICON[chosen.mode]} 去：{summary(chosen.outbound)}
              </Text>
              {chosen.inbound.length ? <Text style={s.body}>{ICON[chosen.mode]} 回：{summary(chosen.inbound)}</Text> : null}
              {chosen.price ? <Text style={s.small}>{chosen.price}（参考）</Text> : null}
            </>
          ) : (
            <Text style={s.small}>没有查到可靠的班次。</Text>
          )}
          <Text style={s.body}>🏨 住处：{d.selection.base?.name || `还没选（推荐了 ${t.hotels.length} 家）`}</Text>
          <Text style={{ color: C.link, marginTop: 2 }}>查看详情、换交通、选住处 ▾</Text>
        </Pressable>
      ) : null}
      {t && open ? (
        <>
          <Pressable onPress={() => setOpen(false)}>
            <Text style={{ color: C.link }}>收起 ▴</Text>
          </Pressable>
          {chosen ? (
            <>
              <Text style={[s.body, { fontWeight: "600" }]}>已选交通（排日程会按它安排第一天和最后一天）</Text>
              {option(chosen)}
            </>
          ) : t.options.length === 0 ? (
            <Text style={s.small}>没有查到可靠的班次，请用下面的链接直接查。</Text>
          ) : null}
          {others.length ? (
            <Pressable onPress={() => setAllOpts(!allOpts)}>
              <Text style={{ color: C.link }}>{allOpts ? "收起其他方案" : `看看其他 ${others.length} 个方案（${others.map((o) => MODE_CN[o.mode] || o.mode).join("、")}）`}</Text>
            </Pressable>
          ) : null}
          {allOpts ? others.map(option) : null}
          {t.notes ? <Text style={s.small}>{t.notes}</Text> : null}

          {t.hotels.length ? <Text style={[s.body, { fontWeight: "600", marginTop: 4 }]}>住在哪里</Text> : null}
          {hotels.map((h) => {
            const isBase = d.selection.base?.name === h.name;
            return (
              <View key={h.id} style={[{ gap: 4, padding: 12, borderRadius: 12, borderWidth: isBase ? 2 : 1, borderColor: isBase ? C.ink : C.line }]}>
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
                </View>
              </View>
            );
          })}
          {t.hotels.length > 2 ? (
            <Pressable onPress={() => setAllHotels(!allHotels)}>
              <Text style={{ color: C.link }}>{allHotels ? "收起" : `再看 ${t.hotels.length - 2} 家`}</Text>
            </Pressable>
          ) : null}

          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
            {t.links.map((l) => (
              <Pressable key={l.label} onPress={() => Linking.openURL(l.url)} style={{ paddingHorizontal: 12, minHeight: 34, justifyContent: "center", borderRadius: 99, backgroundColor: C.soft }}>
                <Text style={{ fontSize: 13, fontWeight: "600", color: C.ink }}>{l.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={s.small}>这些网站的链接已经带上出发地、目的地、日期和人数，用来查实时价格和余票。</Text>
        </>
      ) : null}
    </Card>
  );
}
