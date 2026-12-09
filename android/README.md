# TripMate 安卓 App

这是一个 WebView App：用手机系统自带的 Android System WebView 打开 https://tripmateryan.vercel.app ，不需要安装 Chrome。网站更新后，App 自动显示新版本，不用重装。

网站通过 `window.TripMateAndroid`（见 `lib/native.ts`）调用 App 的打印（另存为 PDF）和保存备份文件功能。

- 打包：每次推送 `android/` 下的改动，GitHub Actions 会自动打包。也可以在 Actions → Build Android APK 里手动点 Run workflow。
- 下载：仓库的 Releases 页面，或 `android-build` 分支里的 `TripMate.apk`。
- 签名：密钥不在仓库里，来自仓库 Secrets `TRIPMATE_KEYSTORE_BASE64` / `TRIPMATE_KEYSTORE_PASSWORD`。必须一直用同一个密钥，新版本才能覆盖安装。
- 升级 App 本身（图标、名字、网址）时，把 `app/build.gradle` 里的 `versionCode` 加 1。
