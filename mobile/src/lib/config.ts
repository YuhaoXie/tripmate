// Build-time keys (from app.config.ts `extra`). Google/AMap Android keys are locked to this app's package and certificate.
import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra || {}) as Record<string, string>;

export const KEYS = {
  google: extra.googleKey || "",
  /** Key for Google REST APIs (Places, Routes, Static Maps). */
  googleRest: extra.googleRestKey || extra.googleKey || "",
  amapWeb: extra.amapWebKey || "",
  hasAmapAndroid: !!extra.hasAmapAndroidKey,
  ignav: extra.ignavKey || "",
  certSha1: (extra.certSha1 || "").replace(/:/g, "").toUpperCase(),
  defaultDeepseek: extra.defaultDeepseekKey || "",
};
export const PACKAGE = "com.yuhaoxie.tripmate";

/** Headers that let an Android-restricted Google key call Places/Routes from the app. */
export const googleHeaders = (): Record<string, string> => ({
  "X-Goog-Api-Key": KEYS.googleRest,
  ...(KEYS.certSha1 ? { "X-Android-Package": PACKAGE, "X-Android-Cert": KEYS.certSha1 } : {}),
});
