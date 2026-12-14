// Home: saved destinations.
import { router } from "expo-router";
import { useEffect } from "react";
import { Alert, AppState, FlatList, Pressable, Text, View } from "react-native";
import { checkUpdate, hasUpdate, useUpdate } from "../lib/update";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "../state";
import { Btn, Card, s } from "../ui/kit";
import { C } from "../ui/theme";

export default function Home() {
  const { list, remove, aiKey, ready, mapProvider } = useApp();
  const ins = useSafeAreaInsets();
  const upd = useUpdate();
  useEffect(() => {
    checkUpdate(true);
    const sub = AppState.addEventListener("change", (st) => st === "active" && checkUpdate(true));
    return () => sub.remove();
  }, []);
  const del = (id: string, title: string) =>
    Alert.alert(`删除“${title}”？`, "删除后无法恢复（除非你之前备份过）。", [
      { text: "取消", style: "cancel" },
      { text: "删除", style: "destructive", onPress: () => remove(id) },
    ]);
  return (
    <View style={{ flex: 1, paddingTop: ins.top }}>
      <View style={{ paddingHorizontal: 18, paddingTop: 12, paddingBottom: 8, flexDirection: "row", alignItems: "center" }}>
        <Text style={[s.h1, { flex: 1 }]}>TripMate</Text>
        <Btn small title="设置" onPress={() => router.push("/settings")} />
      </View>
      {hasUpdate(upd) ? (
        <Pressable onPress={() => router.push("/update")} accessibilityRole="button" style={{ marginHorizontal: 18, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: C.accent, flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={[s.body, { color: "#fff", flex: 1 }]}>🎉 有新版本 {upd.latest!.name}，点这里更新</Text>
          <Text style={{ color: "#fff", fontWeight: "700" }}>›</Text>
        </Pressable>
      ) : null}
      {ready && !aiKey ? (
        <Pressable onPress={() => router.push("/settings")} style={{ marginHorizontal: 18, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: C.soft }}>
          <Text style={s.body}>还没有设置 AI 密钥，现在会显示示例数据。点这里去设置 DeepSeek 密钥。</Text>
        </Pressable>
      ) : null}
      <FlatList
        data={list}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ padding: 18, paddingBottom: 40 + ins.bottom, gap: 10 }}
        ListHeaderComponent={
          <View style={{ gap: 10, marginBottom: 6 }}>
            <Pressable onPress={() => router.push("/now")} accessibilityRole="button">
              <Card style={{ backgroundColor: C.accent, borderColor: C.accent, gap: 4 }}>
                <Text style={[s.h2, { color: "#fff" }]}>📍 现在去哪玩</Text>
                <Text style={[s.body, { color: "#fff" }]}>到了不知道玩什么？根据你现在的位置、时间和天气，马上给一条几小时的路线。</Text>
              </Card>
            </Pressable>
            <Pressable onPress={() => router.push("/new")} accessibilityRole="button">
              <Card style={{ gap: 4 }}>
                <Text style={s.h2}>🧳 规划一次旅行</Text>
                <Text style={s.body}>出发前慢慢规划：说一个地方，AI 推荐约 50 个去处，挑好后排出每天的行程和路线。</Text>
              </Card>
            </Pressable>
            <Text style={[s.small, { marginTop: 8 }]}>
              我的行程（{list.length}）· 地图：{mapProvider === "amap" ? "高德" : "Google"}
            </Text>
          </View>
        }
        ListEmptyComponent={
          ready ? (
            <Card>
              <Text style={s.body}>还没有保存的行程。用上面两个入口开始吧。</Text>
            </Card>
          ) : undefined
        }
        renderItem={({ item: x }) => (
          <Pressable onPress={() => router.push(`/trip/${x.id}`)} accessibilityRole="button">
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.h2}>{x.title}</Text>
                <Text style={s.small}>
                  {x.kind === "now"
                    ? `现在玩 · ${new Date(x.createdAt).toLocaleDateString("zh-CN")} · ${x.selection.ids.length} 站`
                    : `旅行规划 · ${x.items.length} 个推荐 · 已选 ${x.selection.ids.length}${x.plan ? " · 已排日程" : ""}`}
                </Text>
              </View>
              <Pressable accessibilityLabel={`删除 ${x.title}`} hitSlop={10} onPress={() => del(x.id, x.title)} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 18, color: C.mute }}>✕</Text>
              </Pressable>
            </Card>
          </Pressable>
        )}
      />
    </View>
  );
}
