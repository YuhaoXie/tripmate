// Keep the app working while it is in the background: an Android foreground service (with an ongoing
// "TripMate 正在…" notification) keeps the process alive until all AI jobs have finished.
import { Platform } from "react-native";
import BackgroundService from "react-native-background-actions";

let running = false;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function keepAlive(active: () => number, describe: () => string) {
  if (Platform.OS !== "android" || running) return;
  running = true;
  try {
    await BackgroundService.start(
      async () => {
        let last = "";
        while (active() > 0) {
          const d = describe();
          if (d !== last) {
            last = d;
            await BackgroundService.updateNotification({ taskDesc: d }).catch(() => {});
          }
          await sleep(1500);
        }
      },
      {
        taskName: "tripmate-jobs",
        taskTitle: "TripMate 正在工作",
        taskDesc: describe(),
        taskIcon: { name: "ic_launcher", type: "mipmap" },
        color: "#E8552D",
        linkingURI: "tripmate://",
        foregroundServiceType: ["dataSync"],
      } as any,
    );
  } catch {
    running = false;
  }
}

export async function release() {
  if (Platform.OS !== "android") return;
  try {
    if (BackgroundService.isRunning()) await BackgroundService.stop();
  } catch {}
  running = false;
}
