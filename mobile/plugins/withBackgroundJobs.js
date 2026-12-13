// Config plugin: let the background-actions foreground service run as a "dataSync" service (required on Android 14+).
const { withAndroidManifest, AndroidConfig } = require("expo/config-plugins");

const SERVICE = "com.asterinet.react.bgactions.RNBackgroundActionsTask";

module.exports = function withBackgroundJobs(config) {
  config = AndroidConfig.Permissions.withPermissions(config, [
    "android.permission.FOREGROUND_SERVICE",
    "android.permission.FOREGROUND_SERVICE_DATA_SYNC",
    "android.permission.POST_NOTIFICATIONS",
    "android.permission.WAKE_LOCK",
  ]);
  return withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    app.service = app.service || [];
    let svc = app.service.find((s) => s.$["android:name"] === SERVICE);
    if (!svc) {
      svc = { $: { "android:name": SERVICE } };
      app.service.push(svc);
    }
    svc.$["android:foregroundServiceType"] = "dataSync";
    svc.$["android:exported"] = "false";
    return c;
  });
};
