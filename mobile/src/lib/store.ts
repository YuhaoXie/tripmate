// Local persistence (AsyncStorage). Everything stays on the phone.
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { Destination } from "./types";

export interface Settings {
  /** DeepSeek (sk-...) or Claude (sk-ant-...) API key, stored only on this phone. */
  aiKey: string;
  /** Which map to show. "auto" = 高德 when the phone's IP is in China, Google elsewhere. */
  map: "auto" | "google" | "amap";
  /** User agreed to the AMap SDK privacy terms (required by AMap before the SDK runs). */
  amapPrivacy: boolean;
}
export const DEFAULT_SETTINGS: Settings = { aiKey: "", map: "auto", amapPrivacy: false };

const K_DEST = "tripmate.destinations.v1";
const K_SET = "tripmate.settings.v1";

export async function loadDestinations(): Promise<Destination[]> {
  try {
    const s = await AsyncStorage.getItem(K_DEST);
    return s ? JSON.parse(s) : [];
  } catch {
    return [];
  }
}
export async function saveDestinations(list: Destination[]) {
  try {
    await AsyncStorage.setItem(K_DEST, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}
export async function loadSettings(): Promise<Settings> {
  try {
    const s = await AsyncStorage.getItem(K_SET);
    return { ...DEFAULT_SETTINGS, ...(s ? JSON.parse(s) : {}) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}
export const saveSettings = (s: Settings) => AsyncStorage.setItem(K_SET, JSON.stringify(s)).catch(() => {});
