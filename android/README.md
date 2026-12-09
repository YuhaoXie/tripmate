# TripMate 安卓 App

这是一个 Trusted Web Activity：用 Chrome 全屏打开 https://tripmateryan.vercel.app ，没有地址栏。网站更新后，App 自动显示新版本，不用重装。

- 打包：每次推送 `android/` 下的改动，GitHub Actions 会自动打包。也可以在 Actions → Build Android APK 里手动点 Run workflow。
- 下载：仓库的 Releases 页面，或 `android-build` 分支里的 `TripMate.apk`。
- 签名：密钥不在仓库里，来自仓库 Secrets `TRIPMATE_KEYSTORE_BASE64` / `TRIPMATE_KEYSTORE_PASSWORD`。它的指纹写在网站的 `public/.well-known/assetlinks.json`，两者必须对应，否则 App 顶部会出现地址栏。
- 升级 App 本身（图标、名字、网址）时，把 `app/build.gradle` 里的 `versionCode` 加 1。
