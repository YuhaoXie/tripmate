// 现在去哪玩 (P 人模式): locate the user, ask a few quick questions, then build a ready-to-go route.
import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeSignal } from "../lib/ai";
import { locate, type Here } from "../lib/here";
import { nowPlan } from "../lib/now";
import { searchPlace } from "../lib/places";
import { weatherNow } from "../lib/weather";
import { useApp } from "../state";
import { Btn, Card, Chip, Field, s } from "../ui/kit";
import { C } from "../ui/theme";

const WHEN = [
  ["now", "现在"],
  ["30", "30 分钟后"],
  ["60", "1 小时后"],
  ["18", "傍晚 6 点"],
  ["20", "晚上 8 点"],
] as const;
const HOW_LONG: [string, number][] = [["1–2 小时", 1.5], ["2–3 小时", 2.5], ["半天", 4.5], ["一整晚", 4]];
const WANTS = ["吃饭", "咖啡甜品", "景点打卡", "逛街市集", "散步看风景", "看展博物馆", "夜生活/小酒馆", "室内活动"];
const WHO = ["一个人", "情侣", "朋友", "带孩子", "带父母"];
const MOVES = [["walk", "步行"], ["transit", "公共交通"], ["drive", "开车/打车"]] as const;
const BUDGET = ["随便", "省钱", "吃好点"];

function startDate(w: string) {
  const d = new Date();
  if (w === "now") d.setMinutes(d.getMinutes() + 10);
  else if (w === "30" || w === "60") d.setMinutes(d.getMinutes() + Number(w));
  else d.setHours(Number(w), 0, 0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return d;
}

export default function NowScreen() {
  const { aiKey, upsert, region } = useApp();
  const ins = useSafeAreaInsets();
  const [here, setHere] = useState<Here | null>(null);
  const [locErr, setLocErr] = useState("");
  const [locating, setLocating] = useState(false);
  const [where, setWhere] = useState("");
  const [weather, setWeather] = useState("");
  const [when, setWhen] = useState<string>("now");
  const [len, setLen] = useState(HOW_LONG[1]);
  const [wants, setWants] = useState<string[]>([]);
  const [who, setWho] = useState("");
  const [move, setMove] = useState<"walk" | "transit" | "drive">("transit");
  const [budget, setBudget] = useState("随便");
  const [extra, setExtra] = useState("");
  const [gen, setGen] = useState<{ status: string; searches: string[] } | null>(null);
  const [err, setErr] = useState("");
  const sig = useRef<ReturnType<typeof makeSignal> | null>(null);

  async function doLocate() {
    setLocating(true);
    setLocErr("");
    try {
      const h = await locate();
      setHere(h);
      weatherNow(h.gpsLat, h.gpsLng).then(setWeather);
    } catch (e: any) {
      setLocErr(e.message || "定位失败，可以直接输入你在哪里。");
    } finally {
      setLocating(false);
    }
  }
  useEffect(() => {
    doLocate();
  }, []);

  async function typed() {
    const t = where.trim();
    if (!t) return;
    setLocating(true);
    setLocErr("");
    try {
      const mainland = !!region?.inChina && /[一-龥]/.test(t);
      const h = await searchPlace(t, { mainland, city: "" });
      if (!h) throw new Error("没找到这个地方，换个写法试试（比如街道名 + 城市）。");
      const city = h.address.split(/[,，]/).slice(-3, -2)[0]?.trim() || "";
      const nh: Here = { lat: h.lat, lng: h.lng, gpsLat: h.lat, gpsLng: h.lng, name: h.name, city: city || t, country: mainland ? "中国" : "", mainland };
      setHere(nh);
      weatherNow(h.lat, h.lng).then(setWeather);
    } catch (e: any) {
      setLocErr(e.message);
    } finally {
      setLocating(false);
    }
  }

  async function go() {
    if (!here) return;
    setErr("");
    setGen({ status: "准备中…", searches: [] });
    sig.current = makeSignal();
    const st = startDate(when);
    const hours = len[0] === "一整晚" ? Math.min(5, Math.max(2, 23.5 - st.getHours() - st.getMinutes() / 60)) : len[1];
    try {
      const d = await nowPlan(
        aiKey,
        {
          here,
          startAt: st,
          hours,
          info: {
            duration: len[0],
            wants,
            who: who || "未说明",
            move,
            budget,
            extra,
            weather,
            startLabel: WHEN.find((w) => w[0] === when)?.[1] || "现在",
          },
        },
        {
          signal: sig.current,
          onProgress: (e) => setGen((g) => (!g ? g : { status: e.status ?? (e.chars ? `正在排路线…已写出 ${e.chars} 字` : g.status), searches: e.search ? [...g.searches, e.search] : g.searches })),
        },
      );
      upsert(d);
      router.replace(`/trip/${d.id}`);
    } catch (e: any) {
      if (e.status !== -1) setErr(e.message || String(e));
    } finally {
      setGen(null);
    }
  }

  const toggleWant = (w: string) => setWants((l) => (l.includes(w) ? l.filter((x) => x !== w) : [...l, w]));
  const nowH = new Date().getHours();

  return (
    <View style={{ flex: 1, paddingTop: ins.top }}>
      <View style={{ paddingHorizontal: 18, paddingTop: 8, paddingBottom: 6, flexDirection: "row", alignItems: "center" }}>
        <Btn small title="‹ 返回" onPress={() => (gen ? sig.current?.abort() : null, router.back())} />
        <Text style={[s.h2, { flex: 1, textAlign: "center", marginRight: 64 }]}>现在去哪玩</Text>
      </View>

      {gen ? (
        <ScrollView contentContainerStyle={{ padding: 18, gap: 12 }}>
          <Card style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <ActivityIndicator color={C.accent} />
              <Text style={[s.body, { fontWeight: "600", flex: 1 }]}>{gen.status}</Text>
            </View>
            <Text style={s.small}>正在根据你的位置、时间和天气联网查找，通常需要 1 分钟左右。</Text>
            {gen.searches.slice(-5).map((q, i) => (
              <Text key={i} style={s.small}>🔍 {q}</Text>
            ))}
            <Btn small title="取消" onPress={() => sig.current?.abort()} />
          </Card>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, gap: 14, paddingBottom: 40 + ins.bottom }} keyboardShouldPersistTaps="handled">
          <Card style={{ gap: 8 }}>
            <Text style={[s.body, { fontWeight: "700" }]}>📍 你在哪里</Text>
            {locating ? (
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <ActivityIndicator color={C.ink} />
                <Text style={s.small}>正在定位…</Text>
              </View>
            ) : here ? (
              <Text style={s.body}>{here.name}{here.city && !here.name.includes(here.city) ? `，${here.city}` : ""}</Text>
            ) : null}
            {weather ? <Text style={s.small}>🌤 {weather}</Text> : null}
            {locErr ? <Text style={{ color: C.bad, fontSize: 14 }}>{locErr}</Text> : null}
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <View style={{ flex: 1 }}>
                <Field value={where} onChangeText={setWhere} placeholder={here ? "不对？输入你在哪里" : "输入你在哪里（街道 + 城市）"} onSubmitEditing={typed} returnKeyType="search" />
              </View>
              <Btn title={where.trim() ? "确定" : "重新定位"} onPress={where.trim() ? typed : doLocate} disabled={locating} />
            </View>
          </Card>

          <Q title="什么时候出发">
            {WHEN.map(([k, l]) => (
              <Chip key={k} label={l} on={when === k} onPress={() => setWhen(k)} {...(!["now", "30", "60"].includes(k) && Number(k) <= nowH ? { onPress: undefined, label: l + "（已过）" } : {})} />
            ))}
          </Q>
          <Q title="玩多久">
            {HOW_LONG.map((x) => (
              <Chip key={x[0]} label={x[0]} on={len[0] === x[0]} onPress={() => setLen(x)} />
            ))}
          </Q>
          <Q title="想做什么（可多选，不选就都推荐）">
            {WANTS.map((w) => (
              <Chip key={w} label={w} on={wants.includes(w)} onPress={() => toggleWant(w)} />
            ))}
          </Q>
          <Q title="和谁一起">
            {WHO.map((w) => (
              <Chip key={w} label={w} on={who === w} onPress={() => setWho(who === w ? "" : w)} />
            ))}
          </Q>
          <Q title="怎么走">
            {MOVES.map(([k, l]) => (
              <Chip key={k} label={l} on={move === k} onPress={() => setMove(k)} />
            ))}
          </Q>
          <Q title="预算">
            {BUDGET.map((b) => (
              <Chip key={b} label={b} on={budget === b} onPress={() => setBudget(b)} />
            ))}
          </Q>
          <Field label="还有什么要求（可不填）" value={extra} onChangeText={setExtra} placeholder="比如：想吃辣的；不想排队；要能拍照" maxLength={200} />
          <Btn title="给我一条路线" kind="acc" onPress={go} disabled={!here} />
          {!aiKey ? <Text style={s.small}>还没设置 AI 密钥，会显示示例数据。</Text> : null}
          {err ? <Text style={{ color: C.bad, fontSize: 15 }}>{err}</Text> : null}
        </ScrollView>
      )}
    </View>
  );
}

function Q({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={[s.body, { fontWeight: "700" }]}>{title}</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{children}</View>
    </View>
  );
}
