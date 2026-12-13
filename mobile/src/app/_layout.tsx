import * as Notifications from "expo-notifications";
import { router, Stack, usePathname } from "expo-router";
import { useEffect } from "react";
import { StatusBar } from "expo-status-bar";
import { Modal, Platform, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppProvider, setCurrentPath, useApp } from "../state";
import { Btn, s } from "../ui/kit";
import { C } from "../ui/theme";

/** AMap requires showing its privacy terms and getting consent before the SDK may run. */
function AmapConsent() {
  const { settings, setSettings, mapProvider, region } = useApp();
  const need = Platform.OS === "android" && region !== null && mapProvider === "amap" && !settings.amapPrivacy;
  return (
    <Modal visible={need} transparent animationType="fade">
      <View style={{ flex: 1, backgroundColor: "#0007", justifyContent: "center", padding: 24 }}>
        <View style={{ backgroundColor: C.panel, borderRadius: 18, padding: 20, gap: 12 }}>
          <Text style={s.h2}>使用高德地图</Text>
          <Text style={s.body}>
            TripMate 将用高德地图显示地图、搜索国内地点（在中国大陆时自动使用）。高德地图 SDK 会按其隐私政策处理设备信息和网络信息（不使用你的定位）。
          </Text>
          <Text style={s.small}>高德地图隐私政策：https://lbs.amap.com/pages/privacy/</Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Btn title="改用 Google 地图" onPress={() => setSettings({ ...settings, map: "google" })} style={{ flex: 1 }} />
            <Btn title="同意并继续" kind="pri" onPress={() => setSettings({ ...settings, amapPrivacy: true })} style={{ flex: 1 }} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Remembers the current screen, and opens the right screen when a notification is tapped. */
function RouteTracker() {
  const path = usePathname();
  useEffect(() => {
    setCurrentPath(path);
  }, [path]);
  useEffect(() => {
    const open = (r: Notifications.NotificationResponse | null) => {
      const url = r?.notification.request.content.data?.url;
      if (typeof url === "string" && url.startsWith("/")) router.push(url as any);
    };
    Notifications.getLastNotificationResponseAsync().then(open).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
  return null;
}

export default function Layout() {
  return (
    <SafeAreaProvider>
      <AppProvider>
        <StatusBar style="dark" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: "slide_from_right" }} />
        <AmapConsent />
        <RouteTracker />
      </AppProvider>
    </SafeAreaProvider>
  );
}
