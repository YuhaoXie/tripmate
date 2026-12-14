// Check for a new version, download it and open Android's installer.
import { router } from "expo-router";
import { useEffect } from "react";
import { Alert, AppState, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CURRENT_BUILD, CURRENT_VERSION, checkUpdate, downloadUpdate, hasUpdate, installUpdate, openInBrowser, openReleasePage, useUpdate } from "../lib/update";
import { useApp } from "../state";
import { Btn, Card, s } from "../ui/kit";
import { C } from "../ui/theme";

const mb = (n: number) => `${(n / 1048576).toFixed(0)} MB`;
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString("zh-CN", { month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

async function install() {
  try {
    await installUpdate();
  } catch (e: any) {
    Alert.alert("打不开安装程序", `${e?.message || e}\n\n可以改用浏览器下载安装包。`, [
      { text: "取消", style: "cancel" },
      { text: "用浏览器下载", onPress: openInBrowser },
    ]);
  }
}

export default function UpdateScreen() {
  const u = useUpdate();
  const { jobs, runJob, cancelJob, clearJob } = useApp();
  const ins = useSafeAreaInsets();
  const job = jobs.update;
  const downloading = !!job && !job.error;
  const avail = hasUpdate(u);

  useEffect(() => {
    checkUpdate(false);
  }, []);

  function download() {
    clearJob("update");
    runJob({
      id: "update",
      label: "下载新版本",
      url: "/update",
      run: async (progress, signal) => {
        progress({ status: "正在下载新版本…" });
        return downloadUpdate((p) => progress({ status: `正在下载新版本… ${Math.round(p * 100)}%` }), signal);
      },
      onDone: () => {
        // Still in the app: go straight to the installer. Otherwise notify, and the tap brings the user back here.
        if (AppState.currentState === "active") {
          install();
          return;
        }
        return { title: "新版本下载好了", body: "点这里安装 TripMate 新版本。", url: "/update" };
      },
    });
  }

  const pct = Math.round((u.progress ?? 0) * 100);
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 18, paddingTop: ins.top + 12, paddingBottom: ins.bottom + 40, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <Text style={[s.h1, { flex: 1 }]}>检查更新</Text>
        <Btn small title="完成" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} />
      </View>

      <Card style={{ gap: 6 }}>
        <Text style={s.small}>当前版本</Text>
        <Text style={s.h2}>TripMate {CURRENT_VERSION}</Text>
        {!CURRENT_BUILD ? <Text style={s.small}>这是开发版，不能自动更新。</Text> : null}
      </Card>

      {u.checking ? (
        <Card><Text style={s.body}>正在检查…</Text></Card>
      ) : u.error ? (
        <Card style={{ gap: 10 }}>
          <Text style={{ color: C.bad }}>{u.error}</Text>
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Btn small title="重试" onPress={() => checkUpdate(false)} />
            <Btn small title="打开下载页面" onPress={openReleasePage} />
          </View>
        </Card>
      ) : u.latest && !avail ? (
        <Card style={{ gap: 10 }}>
          <Text style={[s.h2, { color: C.ok }]}>已经是最新版本</Text>
          <Text style={s.small}>最新发布：{u.latest.name}，{day(u.latest.date)}</Text>
          <Btn small title="再检查一次" onPress={() => checkUpdate(false)} />
        </Card>
      ) : u.latest ? (
        <Card style={{ gap: 10, borderColor: C.accent }}>
          <Text style={[s.h2, { color: C.accent }]}>有新版本：{u.latest.name}</Text>
          <Text style={s.small}>
            {day(u.latest.date)} 发布{u.latest.size ? ` · 安装包 ${mb(u.latest.size)}` : ""}
          </Text>
          {u.latest.notes ? <Text style={s.body}>{u.latest.notes}</Text> : null}

          {downloading ? (
            <View style={{ gap: 8 }}>
              <View style={{ height: 8, borderRadius: 99, backgroundColor: C.soft, overflow: "hidden" }}>
                <View style={{ width: `${pct}%`, height: 8, backgroundColor: C.accent }} />
              </View>
              <Text style={s.small}>正在下载 {pct}%。可以离开 App，下载好会通知你。</Text>
              <Btn small title="取消下载" onPress={() => cancelJob("update")} />
            </View>
          ) : u.file ? (
            <View style={{ gap: 8 }}>
              <Btn title="安装新版本" kind="pri" onPress={install} />
              <Text style={s.small}>第一次更新时，安卓会让你允许 TripMate 安装应用，打开开关后返回即可。你的目的地和设置都会保留。</Text>
            </View>
          ) : (
            <View style={{ gap: 8 }}>
              <Btn title="下载并安装" kind="pri" onPress={download} />
              {job?.error ? <Text style={{ color: C.bad }}>{job.error}</Text> : null}
              <Btn small title="下载不了？用浏览器下载" onPress={openInBrowser} />
            </View>
          )}
        </Card>
      ) : null}

      <Text style={s.small}>打开 App 时会自动检查（每几个小时一次），有新版本时首页会提示。</Text>
    </ScrollView>
  );
}
