// New destination: short chat with follow-up questions, then AI research builds ~50 recommendations.
import { router } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { chatTurn, recommend } from "../lib/pipeline";
import type { Brief, ChatMessage, Destination, Question } from "../lib/types";
import { uid, ymd } from "../lib/util";
import { getCurrentPath, useApp } from "../state";
import { Btn, Card, Chip, Field, s } from "../ui/kit";
import { C } from "../ui/theme";

const EXAMPLES = ["帮我查查京都有什么好玩的", "带爸妈去成都玩 4 天", "下个月想去冰岛自驾一周", "周末在上海，想吃好吃的看展"];

const GEN = "recommend:new";
const CHAT = "chat:new";

export default function NewTrip() {
  const { aiKey, upsert, draft, setDraft, jobs, runJob, cancelJob, clearJob } = useApp();
  const ins = useSafeAreaInsets();
  const { msgs, brief } = draft;
  const [text, setText] = useState("");
  const [picks, setPicks] = useState<Record<string, string[]>>({});
  const scroll = useRef<any>(null);
  const gen = jobs[GEN] && !jobs[GEN].error ? jobs[GEN] : null;
  const busy = !!jobs[CHAT] && !jobs[CHAT].error;
  const err = jobs[GEN]?.error || jobs[CHAT]?.error || "";
  const last = msgs[msgs.length - 1];
  const openQs = last?.role === "assistant" ? last.questions || [] : [];

  async function send(userText: string) {
    const t = userText.trim();
    if (!t || busy || gen) return;
    const next = [...msgs, { role: "user" as const, content: t }];
    setDraft({ msgs: next, brief });
    setText("");
    setPicks({});
    clearJob(CHAT);
    clearJob(GEN);
    await runJob({
      id: CHAT,
      label: "AI 追问",
      url: "/new",
      run: () => chatTurn(aiKey, next.map(({ role, content }) => ({ role, content }))),
      onDone: (r) => {
        const msgs2 = [...next, { role: "assistant" as const, content: r.reply, questions: r.questions }];
        setDraft({ msgs: msgs2, brief: r.brief });
        if (r.ready) {
          generate(r.brief, msgs2);
          return;
        }
        return { title: "AI 想再问你几个问题", body: r.reply, url: "/new" };
      },
    });
  }

  function answer() {
    const lines = openQs.map((q) => (picks[q.id]?.length ? `${q.question}：${picks[q.id].join("、")}` : "")).filter(Boolean);
    if (text.trim()) lines.push(text.trim());
    if (lines.length) send(lines.join("\n"));
  }

  function generate(b: Brief, chat: ChatMessage[]) {
    clearJob(GEN);
    runJob({
      id: GEN,
      label: `查 ${b.destination || "目的地"}`,
      url: "/new",
      run: (progress, signal) => recommend(aiKey, b, { count: 50, signal, onProgress: progress }),
      onDone: (done) => {
        const now = new Date();
        const st = b.startDate || ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7));
        const end = b.endDate || ymd(new Date(+new Date(st + "T12:00:00") + 2 * 864e5));
        const d: Destination = {
          id: uid(),
          kind: "trip",
          title: b.destination || "新目的地",
          brief: b,
          intro: done.intro,
          categories: done.categories,
          items: done.items,
          sources: done.sources || [],
          filterNote: done.notes || "",
          chat: chat.map(({ role, content }) => ({ role, content })),
          selection: { ids: [], start: st, end, pace: /轻松/.test(b.pace) ? "easy" : /紧/.test(b.pace) ? "fast" : "mid", mode: /自驾|开车|租车/.test(b.transport) ? "drive" : "transit", extra: "", base: null, optimize: false },
          plan: null,
          routes: {},
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        upsert(d);
        setDraft({ msgs: [], brief: null });
        const url = `/trip/${d.id}`;
        if (getCurrentPath() === "/new") {
          router.replace(url as any);
          return;
        }
        return { title: `${d.title} 的推荐清单好了`, body: `共 ${d.items.length} 个推荐，点开挑想去的地方。`, url };
      },
    });
  }

  function restart() {
    setDraft({ msgs: [], brief: null });
    clearJob(CHAT);
    clearJob(GEN);
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <View style={{ paddingTop: ins.top + 8, paddingHorizontal: 18, paddingBottom: 6, flexDirection: "row", alignItems: "center" }}>
        <Btn small title="‹ 返回" onPress={() => router.back()} />
        <Text style={[s.h2, { flex: 1, textAlign: "center" }]}>规划一次旅行</Text>
        {msgs.length && !gen ? <Btn small title="重新开始" onPress={restart} /> : <View style={{ width: 64 }} />}
      </View>
      <ScrollView ref={scroll} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} contentContainerStyle={{ padding: 18, gap: 12, paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
        {!msgs.length && (
          <View style={{ gap: 10 }}>
            <Text style={s.h1}>想去哪里玩？</Text>
            <Text style={s.body}>说一个地方，AI 会先问你几个问题，再联网查小红书等平台的最新口碑，整理出约 50 个推荐并标在地图上。挑好想去的地方和日期后，它再帮你排顺路的日程和路线。</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {EXAMPLES.map((x) => (
                <Chip key={x} label={x} onPress={() => send(x)} />
              ))}
            </View>
          </View>
        )}

        {msgs.map((m, i) => (
          <View key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", backgroundColor: m.role === "user" ? C.ink : C.panel, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14, borderWidth: 1, borderColor: m.role === "user" ? C.ink : C.line }}>
            <Text style={[s.body, m.role === "user" && { color: "#fff" }]}>{m.content}</Text>
          </View>
        ))}

        {openQs.length > 0 && !gen && (
          <Card style={{ gap: 14 }}>
            {openQs.map((q) => (
              <View key={q.id} style={{ gap: 8 }}>
                <Text style={[s.body, { fontWeight: "600" }]}>
                  {q.question}
                  {q.allowMultiple ? <Text style={s.small}>（可多选）</Text> : null}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  {q.options.map((o) => {
                    const on = !!picks[q.id]?.includes(o);
                    return (
                      <Chip
                        key={o}
                        label={o}
                        on={on}
                        onPress={() =>
                          setPicks((p) => {
                            const cur = p[q.id] || [];
                            return { ...p, [q.id]: on ? cur.filter((x) => x !== o) : q.allowMultiple ? [...cur, o] : [o] };
                          })
                        }
                      />
                    );
                  })}
                </View>
              </View>
            ))}
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Btn title="发送回答" kind="pri" onPress={answer} disabled={busy} style={{ flex: 1 }} />
              <Btn title="跳过，直接推荐" onPress={() => brief && generate(brief, msgs)} disabled={busy || !brief} style={{ flex: 1 }} />
            </View>
          </Card>
        )}

        {busy && !gen ? (
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <ActivityIndicator color={C.ink} />
            <Text style={s.small}>AI 正在想…</Text>
          </View>
        ) : null}

        {gen && (
          <Card style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
              <ActivityIndicator color={C.accent} />
              <Text style={[s.body, { fontWeight: "600", flex: 1 }]}>{gen.status}</Text>
            </View>
            <Text style={s.small}>联网搜索和整理约 50 个推荐通常需要 2–4 分钟。可以切到别的应用，好了会通知你。</Text>
            {gen.searches.slice(-6).map((q, i) => (
              <Text key={i} style={s.small}>
                🔍 {q}
              </Text>
            ))}
            {gen.chars > 0 ? <Text style={s.small}>已整理 {gen.chars} 字</Text> : null}
            <Btn small title="取消" onPress={() => cancelJob(GEN)} />
          </Card>
        )}

        {err ? <Text style={{ color: C.bad, fontSize: 15 }}>{err}</Text> : null}
      </ScrollView>

      {!gen && (
        <View style={{ flexDirection: "row", gap: 8, padding: 12, paddingBottom: 12 + ins.bottom, borderTopWidth: 1, borderColor: C.line, backgroundColor: C.bg }}>
          <View style={{ flex: 1 }}>
            <Field value={text} onChangeText={setText} placeholder={msgs.length ? "补充回答，或直接输入…" : "比如：帮我查查京都有什么好玩的"} onSubmitEditing={() => (openQs.length ? answer() : send(text))} returnKeyType="send" />
          </View>
          <Btn title="发送" kind="pri" onPress={() => (openQs.length ? answer() : send(text))} disabled={busy || (!text.trim() && !Object.keys(picks).length)} />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
