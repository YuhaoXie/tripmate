// Build-time keys (from app.config.ts `extra`). Google/AMap Android keys are locked to this app's package and certificate.
import Constants from "expo-constants";

// (__TRIPMATE_EXTRA__: browser tests only, where the build settings are not embedded.)
const extra = { ...(Constants.expoConfig?.extra || {}), ...((globalThis as any).__TRIPMATE_EXTRA__ || {}) } as Record<string, string>;

export const KEYS = {
  google: extra.googleKey || "",
  /** Key for Google REST APIs (Places, Routes, Static Maps). */
  googleRest: extra.googleRestKey || extra.googleKey || "",
  amapWeb: extra.amapWebKey || "",
  hasAmapAndroid: !!extra.hasAmapAndroidKey,
  ignav: extra.ignavKey || "",
  /** TripMate server (Cloudflare) that runs long AI tasks; empty = run them on the phone. */
  serverUrl: extra.serverUrl || "",
  serverToken: extra.serverToken || "",
  certSha1: (extra.certSha1 || "").replace(/:/g, "").toUpperCase(),
};
export const PACKAGE = "com.yuhaoxie.tripmate";

/** Headers that let an Android-restricted Google key call Places/Routes from the app. */
export const googleHeaders = (): Record<string, string> => ({
  "X-Goog-Api-Key": KEYS.googleRest,
  ...(KEYS.certSha1 ? { "X-Android-Package": PACKAGE, "X-Android-Cert": KEYS.certSha1 } : {}),
});
