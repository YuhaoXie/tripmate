// @ts-ignore -- Node built-in, available when Expo reads this config
import { existsSync } from "fs";
import type { ExpoConfig } from "expo/config";

// Keys are injected at build time from GitHub Secrets (see .github/workflows/mobile.yml).
// Google and AMap Android keys are restricted to this app's package + signing certificate.
const env = process.env;

const config: ExpoConfig = {
  name: "TripMate",
  slug: "tripmate",
  scheme: "tripmate",
  version: "3.3.0",
  orientation: "portrait",
  icon: "./assets/icon.png",
  userInterfaceStyle: "light",
  android: {
    package: "com.yuhaoxie.tripmate",
    // CI run number, so every published build installs over the previous one.
    versionCode: Number(env.TRIPMATE_BUILD) || 5,
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#E8552D" },
    // Firebase push ("your plan is ready"), written by CI from the GOOGLE_SERVICES_JSON secret.
    ...(existsSync("./google-services.json") ? { googleServicesFile: "./google-services.json" } : {}),
    permissions: ["REQUEST_INSTALL_PACKAGES", "INTERNET", "ACCESS_NETWORK_STATE", "ACCESS_COARSE_LOCATION", "ACCESS_FINE_LOCATION"],
    blockedPermissions: ["android.permission.RECORD_AUDIO"],
  },
  plugins: [
    "expo-router",
    ["expo-splash-screen", { image: "./assets/splash-icon.png", imageWidth: 180, backgroundColor: "#F6F4EF" }],
    ["react-native-maps", { androidGoogleMapsApiKey: env.GOOGLE_ANDROID_KEY || "" }],
    ["expo-gaode-map", { androidKey: env.AMAP_ANDROID_KEY || "", enableLocation: false }],
    [
      "expo-build-properties",
      {
        android: {
          minSdkVersion: 24,
          // R8 shrinking breaks the AMap SDK (it references optional classes), so keep release code as-is.
          enableMinifyInReleaseBuilds: false,
          enableShrinkResourcesInReleaseBuilds: false,
          extraProguardRules: "-dontwarn com.amap.**\n-keep class com.amap.** { *; }\n-keep class com.autonavi.** { *; }\n-keep class com.loc.** { *; }",
        },
      },
    ],
    "expo-sharing",
    "@react-native-community/datetimepicker",
    ["expo-location", { locationWhenInUsePermission: "TripMate 用你的位置推荐附近现在能去的地方。" }],
    "./plugins/withReleaseSigning",
    "./plugins/withBackgroundJobs",
    ["expo-notifications", { color: "#E8552D" }],
  ],
  extra: {
    googleKey: env.GOOGLE_ANDROID_KEY || "",
    // Places (New) / Routes / Static Maps REST calls. A separate key limited to those APIs; falls back to the Android key.
    googleRestKey: env.GOOGLE_REST_KEY || "",
    amapWebKey: env.AMAP_WEB_KEY || "",
    hasAmapAndroidKey: env.AMAP_ANDROID_KEY ? "1" : "",
    // Optional: live flight fares (https://ignav.com, 1,000 free requests).
    ignavKey: env.IGNAV_API_KEY || "",
    certSha1: env.TRIPMATE_CERT_SHA1 || "",
    buildNumber: env.TRIPMATE_BUILD || "",
    serverUrl: env.TRIPMATE_SERVER_URL || "",
    serverToken: env.TRIPMATE_SERVER_TOKEN || "",
  },
};

export default config;
