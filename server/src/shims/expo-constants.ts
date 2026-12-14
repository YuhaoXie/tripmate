// The app reads its build-time keys from expo-constants; on the server they come from Worker secrets.
import { env } from "cloudflare:workers";

const e = env as unknown as Record<string, string | undefined>;
export default {
  expoConfig: {
    extra: {
      googleKey: e.GOOGLE_REST_KEY || "",
      googleRestKey: e.GOOGLE_REST_KEY || "",
      amapWebKey: e.AMAP_WEB_KEY || "",
      hasAmapAndroidKey: "",
      ignavKey: e.IGNAV_API_KEY || "",
      certSha1: e.TRIPMATE_CERT_SHA1 || "",
    },
  },
};
