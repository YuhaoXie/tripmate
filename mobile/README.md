# TripMate 安卓 App（React Native / Expo）

完全原生的 App，不加载网页，也不依赖任何服务器。AI、地点、路线都直接从手机调用：

- **AI**：DeepSeek（`sk-...`）或 Claude（`sk-ant-...`），密钥由用户在 App 的「设置」里填写，只存在手机上。
- **地图**：手机 IP 在中国大陆时用高德地图，其他地方用 Google 地图（可在设置里手动切换）。
- **地点和路线**：中国大陆目的地用高德数据（POI、评分、人均、驾车/步行/公交路线），其他目的地用 Google Places 和 Routes。
- **口碑**：AI 联网搜索时重点参考小红书、大众点评（国内）、Tripadvisor（海外）；每个推荐都有一键跳转到小红书 App、大众点评或 Tripadvisor 的按钮。
- **大交通和住宿**：查往返机票（配置 Ignav 时为实时价格）、国内高铁车次、推荐酒店；排日程时按到达和离开时间安排。每个结果都有带好日期和人数的携程 / Google 航班 / Skyscanner / Booking 链接。
- **后台运行**：生成推荐、排日程、查交通时可以离开 App（前台服务保持运行），完成或需要回答问题时发通知。
- **PDF**：推荐清单和日程都能导出 PDF（含地图图片），通过系统分享保存或发送。

## 打包

推送 `mobile/` 下的改动后，GitHub Actions（`.github/workflows/mobile.yml`）会自动打包 APK，发布到 Releases 和 `android-build` 分支，并在模拟器里截图检查。

需要的仓库 Secrets：

| Secret | 用途 | 必需 |
|---|---|---|
| `TRIPMATE_KEYSTORE_BASE64` / `TRIPMATE_KEYSTORE_PASSWORD` | App 签名（已配置） | 是 |
| `GOOGLE_ANDROID_KEY` | Google 地图 SDK（Maps SDK for Android），限制为本 App | 海外用户看地图需要 |
| `GOOGLE_REST_KEY` | Places API (New) + Routes API + Maps Static API，只限这三个 API | 海外目的地的评分、路线、PDF 地图需要 |
| `AMAP_ANDROID_KEY` | 高德 Android 地图 SDK Key | 国内用户需要 |
| `AMAP_WEB_KEY` | 高德 Web 服务 Key（国内地点评分/人均、路线、PDF 地图） | 建议 |
| `IGNAV_API_KEY` | 实时机票价格（ignav.com，前 1000 次免费，之后每 1000 次 2 美元）；不填就用 AI 查的参考班次 | 可选 |

签名证书指纹（申请 Google/高德 Key 时要填）：

- 包名：`com.yuhaoxie.tripmate`
- SHA-1：见打包日志里的 “Signing certificate SHA1”

## 本地开发

```bash
npm install
npx tsc --noEmit
npx expo prebuild -p android && npx expo run:android   # 需要 Android SDK
```

## TripMate 服务器（Cloudflare）

找推荐、排日程、查交通住宿和「现在去哪玩」在服务器上运行（`server/`，Cloudflare Workflows），手机交出任务后就可以离开 App；做完后通过 Firebase 推送通知手机。服务器用的是 App 同一份规划代码（`mobile/src/lib/jobs.ts`）。打包时自动部署。

需要的 GitHub secrets：

| Secret | 用途 |
|---|---|
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare 账号 ID |
| `CLOUDFLARE_API_TOKEN` | 部署用 token（模板 Edit Cloudflare Workers） |
| `GOOGLE_SERVICES_JSON` | Firebase 的 google-services.json 全文（推送） |
| `FCM_SERVICE_ACCOUNT` | Firebase 服务账号私钥 JSON 全文（服务器发推送） |

没有 Cloudflare secrets 时，任务在手机上运行（旧方式）。
