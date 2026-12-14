// Local notifications: tell the user when a job finished or the AI needs an answer, while the app is in the background.
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";
import { emitTaskPush } from "./remote";

let asked = false;

Notifications.setNotificationHandler({
  handleNotification: async (n) => {
    // A "task done" push from the TripMate server while the app is open: fetch the result instead of showing it.
    if ((n.request.content.data as any)?.taskId) {
      emitTaskPush();
      return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
    }
    return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false };
  },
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
