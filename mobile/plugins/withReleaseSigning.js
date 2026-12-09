// Config plugin: sign release builds with the TripMate key (provided by CI from GitHub Secrets),
// so new versions install over older ones. Also tunes Gradle memory and CPU architectures for CI.
const { withAppBuildGradle, withGradleProperties } = require("expo/config-plugins");

const SIGNING = `
        release {
            storeFile file(System.getenv("TRIPMATE_KEYSTORE_PATH") ?: "release.keystore")
            storePassword System.getenv("TRIPMATE_KEYSTORE_PASSWORD")
            keyAlias "tripmate"
            keyPassword System.getenv("TRIPMATE_KEYSTORE_PASSWORD")
        }`;

module.exports = function withReleaseSigning(config) {
  config = withAppBuildGradle(config, (c) => {
    let g = c.modResults.contents;
    if (!g.includes('System.getenv("TRIPMATE_KEYSTORE_PATH")')) {
      g = g.replace(/signingConfigs\s*\{/, (m) => m + SIGNING);
      const bt = g.indexOf("buildTypes {");
      const rel = g.indexOf("release {", bt);
      if (bt >= 0 && rel >= 0) {
        const i = g.indexOf("signingConfig signingConfigs.debug", rel);
        if (i >= 0) g = g.slice(0, i) + "signingConfig signingConfigs.release" + g.slice(i + "signingConfig signingConfigs.debug".length);
      }
    }
    c.modResults.contents = g;
    return c;
  });
  return withGradleProperties(config, (c) => {
    const set = (key, value) => {
      const it = c.modResults.find((x) => x.type === "property" && x.key === key);
      if (it) it.value = value;
      else c.modResults.push({ type: "property", key, value });
    };
    set("org.gradle.jvmargs", "-Xmx4g -XX:MaxMetaspaceSize=1g");
    set("reactNativeArchitectures", "arm64-v8a,armeabi-v7a,x86_64");
    return c;
  });
};
