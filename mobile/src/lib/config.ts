// Build-time keys (from app.config.ts `extra`). Google/AMap Android keys are locked to this app's package and certificate.
import Constants from "expo-constants";

const extra = (Constants.expoConfig?.extra || {}) as Record<string, string>;

export const KEYS = {
  google: extra.googleKey || "",
  googleStatic: extra.googleStaticKey || "",
  amapWeb: extra.amapWebKey || "",
  hasAmapAndroid: !!extra.hasAmapAndroidKey,
  certSha1: (extra.certSha1 || "").replace(/:/g, "").toUpperCase(),
  defaultDeepseek: extra.defaultDeepseekKey || "",
};
export const PACKAGE = "com.yuhaoxie.tripmate";

/** Headers that let an Android-restricted Google key call Places/Routes from the app. */
export const googleHeaders = (): Record<string, string> => ({
  "X-Goog-Api-Key": KEYS.google,
  ...(KEYS.certSha1 ? { "X-Android-Package": PACKAGE, "X-Android-Cert": KEYS.certSha1 } : {}),
});
