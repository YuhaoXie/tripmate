// Settings: AI key, map choice, backup/restore.
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { router } from "expo-router";
import * as Sharing from "expo-sharing";
import { useState } from "react";
import { Alert, Linking, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { MODEL, providerOf } from "../lib/ai";
import { KEYS } from "../lib/config";
import { CURRENT_VERSION, hasUpdate, useUpdate } from "../lib/update";
import type { Destination } from "../lib/types";
import { useApp } from "../state";
import { Btn, Card, Field, Seg, s } from "../ui/kit";
import { C } from "../ui/theme";

export default function SettingsScreen() {
  const { settings, setSettings, region, mapProvider, list, replaceAll } = useApp();
  const ins = useSafeAreaInsets();
  const [key, setKey] = useState(settings.aiKey);
  const [show, setShow] = useState(false);
  const upd = useUpdate();
  const k = key.trim();
  const ok = !k || /^sk-[A-Za-z0-9_\-]{16,}$/.test(k);

  async function backup() {
    try {
      const f = new File(Paths.cache, "tripmate-backup.json");
      f.write(JSON.stringify(list));
      await Sharing.shareAsync(f.uri, { mimeType: "application/json", dialogTitle: "保存备份" });
    } catch (e: any) {
      Alert.alert("备份失败", String(e?.message || e));
    }
  }
  async function restore() {
    const r = await DocumentPicker.getDocumentAsync({ type: ["application/json", "text/plain", "*/*"], copyToCacheDirectory: true });
    if (r.canceled || !r.assets?.[0]) return;
    try {
      const arr = JSON.parse(await new File(r.assets[0].uri).text()) as Destination[];
      if (!Array.isArray(arr)) throw new Error("格式不对");
      const add = arr.filter((x) => x?.id && !list.some((y) => y.id === x.id));
      replaceAll([...add, ...list]);
      Alert.alert("已恢复", `导入了 ${add.length} 个目的地。`);
    } catch {
      Alert.alert("恢复失败", "这个文件不是有效的 TripMate 备份。");
    }
  }

  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 18, paddingTop: ins.top + 12, paddingBottom: ins.bottom + 40, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={[s.h1, { flex: 1 }]}>设置</Text>
        <Btn small title="完成" onPress={() => router.back()} />
      </View>

      <Card style={{ gap: 10 }}>
        <Text style={s.h2}>AI 密钥</Text>
        <Text style={s.small}>
          追问、推荐和排日程由 AI 完成，直接从手机调用。填 DeepSeek 密钥（sk- 开头）或 Claude 密钥（sk-ant- 开头）。密钥只保存在这台手机上。
        </Text>
        <Field value={key} onChangeText={setKey} placeholder={KEYS.defaultDeepseek ? "（已内置一个密钥，可不填）" : "sk-..."} secureTextEntry={!show} autoCapitalize="none" autoCorrect={false} />
        {!ok ? <Text style={{ color: C.bad }}>格式看起来不对，密钥应以 sk- 开头。</Text> : k ? <Text style={{ color: C.ok }}>识别为 {providerOf(k) === "anthropic" ? "Claude" : "DeepSeek"}（模型 {MODEL[providerOf(k)]}）</Text> : null}
        <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
          <Btn small title={show ? "隐藏" : "显示"} onPress={() => setShow(!show)} />
          <Btn small title="保存密钥" kind="pri" disabled={!ok} onPress={() => { setSettings({ ...settings, aiKey: k }); Alert.alert("已保存"); }} />
          <Btn small title="去 DeepSeek 创建密钥" onPress={() => Linking.openURL("https://platform.deepseek.com/api_keys")} />
        </View>
      </Card>

      <Card style={{ gap: 10 }}>
        <Text style={s.h2}>地图</Text>
        <Text style={s.small}>
          自动：IP 在中国大陆时用高德地图，其他地方用 Google 地图。{region ? `现在检测到：${region.inChina ? "中国大陆" : region.country || "海外"}，正在用${mapProvider === "amap" ? "高德" : "Google"}。` : "正在检测网络位置…"}
        </Text>
        <Seg value={settings.map} options={[["auto", "自动"], ["amap", "高德"], ["google", "Google"]]} onChange={(m) => setSettings({ ...settings, map: m })} />
        <Text style={s.small}>国内目的地的地点和路线始终用高德数据，海外目的地用 Google 数据。没有 Google 服务的手机请选“高德”。</Text>
      </Card>

      <Card style={{ gap: 10 }}>
        <Text style={s.h2}>备份</Text>
        <Text style={s.small}>目的地只保存在这台手机上。换手机或从网页版搬数据时，用备份文件导入。</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Btn small title="备份到文件" onPress={backup} disabled={!list.length} />
          <Btn small title="从文件恢复" onPress={restore} />
        </View>
      </Card>

      <Card style={{ gap: 10 }}>
        <Text style={s.h2}>版本与更新</Text>
        <Text style={s.small}>
          当前版本 {CURRENT_VERSION}
          {hasUpdate(upd) ? `，有新版本 ${upd.latest!.name} 可以更新` : ""}
        </Text>
        <Btn small title={hasUpdate(upd) ? "查看并更新" : "检查更新"} kind={hasUpdate(upd) ? "pri" : undefined} onPress={() => router.push("/update")} />
      </Card>
    </ScrollView>
  );
}
