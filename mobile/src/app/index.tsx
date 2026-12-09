// Home: saved destinations.
import { router } from "expo-router";
import { Alert, FlatList, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useApp } from "../state";
import { Btn, Card, s } from "../ui/kit";
import { C } from "../ui/theme";

export default function Home() {
  const { list, remove, aiKey, ready, mapProvider } = useApp();
  const ins = useSafeAreaInsets();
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
      {ready && !aiKey ? (
        <Pressable onPress={() => router.push("/settings")} style={{ marginHorizontal: 18, marginBottom: 8, padding: 12, borderRadius: 12, backgroundColor: C.soft }}>
          <Text style={s.body}>还没有设置 AI 密钥，现在会显示示例数据。点这里去设置 DeepSeek 密钥。</Text>
        </Pressable>
      ) : null}
      <FlatList
        data={list}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ padding: 18, paddingBottom: 120 + ins.bottom, gap: 10 }}
        ListHeaderComponent={
          <Text style={[s.small, { marginBottom: 4 }]}>
            我的目的地（{list.length}）· 地图：{mapProvider === "amap" ? "高德" : "Google"}
          </Text>
        }
        ListEmptyComponent={
          ready ? (
            <Card>
              <Text style={s.body}>还没有目的地。点下面的按钮，说一句“帮我查查京都有什么好玩的”就能开始。</Text>
            </Card>
          ) : undefined
        }
        renderItem={({ item: x }) => (
          <Pressable onPress={() => router.push(`/trip/${x.id}`)} accessibilityRole="button">
            <Card style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={s.h2}>{x.title}</Text>
                <Text style={s.small}>
                  {x.items.length} 个推荐 · 已选 {x.selection.ids.length}
                  {x.plan ? " · 已排日程" : ""}
                </Text>
              </View>
              <Pressable accessibilityLabel={`删除 ${x.title}`} hitSlop={10} onPress={() => del(x.id, x.title)} style={{ width: 40, height: 40, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ fontSize: 18, color: C.mute }}>✕</Text>
              </Pressable>
            </Card>
          </Pressable>
        )}
      />
      <View style={{ position: "absolute", left: 18, right: 18, bottom: 18 + ins.bottom }}>
        <Btn title="＋ 查一个新地方" kind="acc" onPress={() => router.push("/new")} />
      </View>
    </View>
  );
}
