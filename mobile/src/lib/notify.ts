// Local notifications: tell the user when a job finished or the AI needs an answer, while the app is in the background.
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

let asked = false;

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export async function ensurePermission() {
  if (asked) return;
  asked = true;
  try {
    if (Platform.OS === "android")
      await Notifications.setNotificationChannelAsync("results", { name: "规划结果", importance: Notifications.AndroidImportance.HIGH });
    const cur = await Notifications.getPermissionsAsync();
    if (!cur.granted && cur.canAskAgain) await Notifications.requestPermissionsAsync();
  } catch {}
}

export async function notify(title: string, body: string, url?: string) {
  try {
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: url ? { url } : {}, ...(Platform.OS === "android" ? { channelId: "results" } : {}) } as any,
      trigger: null,
    });
  } catch {}
}
