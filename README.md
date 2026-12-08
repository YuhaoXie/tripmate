# TripMate · AI 旅行规划网站

说一句“帮我查查 XX 有什么好玩的”，AI 先问你几个问题，然后联网查最新信息，生成一整套推荐（分类、详细介绍、地图标点）。每个目的地单独保存在左侧列表里。打开一个目的地，勾选想去的地方、选好日期，AI 会排出每天的日程，Google 地图会画出每天的路线，并标出哪天太赶。

## 功能

- 任何城市或地区都能查。AI 会追问时间、同行的人、兴趣和节奏，最多两轮。
- 推荐通过 AI（DeepSeek 或 Claude）联网搜索生成，每个地点都用 Google Places 校准坐标，并附 Google 评分和地图链接。
- 推荐可以按分类筛选、搜索，也能补充更多（比如“再来点雨天能去的”）。
- 日程规划会考虑：
  - 开放日期和每周休息日
  - 适合的时段
  - 地点之间的距离
  - 节奏（轻松、适中、紧凑）
  - 住处位置
  - 一日游
  - 你的额外要求
- 路线来自 Google Routes API 的真实路程时间。开车时可以让 Google 优化停靠顺序。
- 松紧评估会给出：
  - 每天的负荷条
  - 按真实路程算出的迟到提醒
  - 没排进去的地点和原因
  - 需要预约的清单
- 每天的行程可以一键打开 Google 地图导航，也可以复制成文字版。
- 推荐清单和最终日程都可以导出 PDF（含地图、Google 评分、官网/订票/小红书链接）。
- 已结束的活动、永久停业的地方会被自动过滤。
- 数据只存在浏览器里，可以备份和恢复成 JSON 文件。

## 支持哪些 AI

支持 **DeepSeek** 和 **Claude** 两种，网站根据密钥自动识别：以 `sk-ant-` 开头的是 Claude，其他以 `sk-` 开头的是 DeepSeek。

- DeepSeek 使用它的 Anthropic 兼容接口（`https://api.deepseek.com/anthropic`）和内置联网搜索 `deepseek_web_search`，默认模型 `deepseek-flash`。
- DeepSeek 不支持强制 JSON 格式，所以网站会把格式要求写进提示词，再自动修补缺失的字段。偶尔可能生成失败，重试一次即可。

## AI 用谁的额度

网站支持两种方式，访客在“AI 设置”里选择：

1. **网站额度**：使用部署者在服务器上配置的 `DEEPSEEK_API_KEY` 或 `ANTHROPIC_API_KEY`，费用由部署者承担。**强烈建议设置 `ACCESS_CODE`**，只有知道访问口令的人才能使用。
2. **自己的 API 密钥**：访客填入自己的 DeepSeek 或 Claude 密钥。密钥只保存在访客自己的浏览器里，每次请求时随请求转发，服务器不保存。

> 不支持“登录 Claude 账户、使用订阅额度”，只能用 API 密钥。

服务器和访客都没有密钥时，网站进入**演示模式**，显示蒙特利尔的示例数据。

## 部署步骤（不需要用命令行，约 30 分钟）

### 第 1 步：准备 DeepSeek 密钥

1. 打开 https://platform.deepseek.com ，登录后先在“充值”页面充一点钱（API 按用量扣费）。
2. 打开“API keys”，点“创建 API key”，复制以 `sk-` 开头的密钥，存到备忘录里。它只显示这一次。

### 第 2 步：Google Cloud（地图、地点、路线）

1. 打开 https://console.cloud.google.com ，新建项目（名称随意，比如 tripmate），按提示绑定信用卡。Google Maps 每月有免费额度。
2. 左上角菜单 → “API 和服务” → “库”，分别搜索并点“启用”：
   - Maps JavaScript API
   - Maps Static API（PDF 里的地图图片用）
   - Places API (New)
   - Routes API
3. “API 和服务” → “凭据” → “创建凭据” → “API 密钥”，**创建两个**：
   - **密钥 A（给浏览器）**：点进去编辑，“API 限制”选“限制密钥”，勾 Maps JavaScript API 和 Maps Static API，保存。网站上线后再回来补“应用限制”（见第 5 步）。
   - **密钥 B（给服务器）**：“API 限制”只勾 Places API (New) 和 Routes API，保存。
4. 建议在“结算” → “预算和提醒”里设置一个每月预算提醒，比如 10 美元。

### 第 3 步：把代码放到 GitHub

1. 在 https://github.com 注册或登录，右上角“+” → “New repository”。名称填 `tripmate`，选 **Private**，点“Create repository”。
2. 在新仓库页面点 “uploading an existing file”。
3. 解压 `TripMate.zip`，打开 `tripmate` 文件夹，**全选里面的所有文件和文件夹**（`app`、`components`、`lib`、`package.json` 等），拖进网页，然后点 “Commit changes”。
   - 注意要拖文件夹里面的内容，不要拖 `tripmate` 文件夹本身，否则 Vercel 找不到 `package.json`。

### 第 4 步：在 Vercel 部署

1. 打开 https://vercel.com ，用 GitHub 账号登录（Hobby 免费版即可）。
2. 点 “Add New…” → “Project”，找到 `tripmate`，点 “Import”。
3. 展开 “Environment Variables”，逐个添加：

| Key | Value |
|---|---|
| `DEEPSEEK_API_KEY` | 第 1 步的 DeepSeek 密钥 |
| `ACCESS_CODE` | 自己编一个口令，比如 `montreal2027` |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | 第 2 步的密钥 A |
| `GOOGLE_SERVER_API_KEY` | 第 2 步的密钥 B |

4. 点 “Deploy”，等 1–2 分钟，会得到一个网址，比如 `https://tripmate-xxx.vercel.app`。

### 第 5 步：给浏览器密钥加域名限制

回到 Google Cloud → 凭据 → 密钥 A → “应用限制”选“网站”，添加 `https://tripmate-xxx.vercel.app/*`（换成你的网址），保存。生效可能需要几分钟。

### 第 6 步：开始使用

打开网址 → 左下角“AI 设置” → 选“网站额度” → 填入 `ACCESS_CODE` 口令 → 保存。然后在首页输入“帮我查查京都有什么好玩的”就可以开始了。

> 以后改了环境变量，需要在 Vercel 的 Deployments 页面点最新一次部署右边的“…” → “Redeploy”才会生效。
>
> 生成推荐和规划日程通常需要 1–3 分钟。代码里已设置 `maxDuration = 300`；如果遇到超时，请在 Vercel 项目的 Settings → Functions 里检查最长运行时间。

### 本地运行（可选，需要 Node.js 20+）

```bash
npm install
cp .env.example .env.local   # 填入密钥；全部不填就是演示模式
npm run dev                  # 打开 http://localhost:3000
```

## 环境变量

| 变量 | 说明 |
|---|---|
| `DEEPSEEK_API_KEY` | 网站自己的 DeepSeek 密钥 |
| `DEEPSEEK_MODEL` | 默认 `deepseek-flash` |
| `ANTHROPIC_API_KEY` | 网站自己的 Claude 密钥（两个都填时优先用 Claude） |
| `CLAUDE_MODEL` | 默认 `claude-sonnet-5-5` |
| `ACCESS_CODE` | 使用网站额度需要的访问口令 |
| `ALLOW_USER_KEYS` | 默认 `true`，允许访客使用自己的密钥 |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | 浏览器地图密钥（限制域名） |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` | 可选 |
| `GOOGLE_SERVER_API_KEY` | 服务器端 Places 和 Routes 密钥 |
| `PLACES_DETAIL_LEVEL` | `enterprise`（默认，含 Google 评分、价位、官网）或 `pro`（更便宜，不含这些） |

## 大概花多少钱

以下是粗略估算，以各家官方价格页为准。

- **DeepSeek**：按 token 计费，联网搜索本身目前不额外收费，生成一个目的地或规划一次日程通常只要几分钱到几毛钱人民币。
- **Claude**（如果用）：生成一个目的地约 $0.2–0.5，其中联网搜索每 1000 次 $10。
- **Google**：每个目的地约 50 次 Places 查询（Text Search Enterprise，每月前 1,000 次免费，之后每 1,000 次 35 美元，相当于每个目的地约 1.75 美元）；每天的路线需要 1 到几次 Routes 请求；地图按加载次数计费。个人使用大多在免费额度内。

## 代码结构

```
app/page.tsx                 主界面（目的地列表、设置）
components/NewTrip.tsx       对话追问 + 生成推荐
components/DestinationView.tsx  推荐列表、地图、规划、日程
components/MapView.tsx       Google 地图（标点、路线、住处）
app/api/chat                 追问（结构化输出）
app/api/recommend            联网搜索 → 结构化推荐 → Places 校准坐标（流式）
app/api/plan                 AI 排日程（流式）
app/api/routes               Google Routes 计算每天的路线
app/api/places               查找住处
lib/server.ts                密钥选择、Claude 调用、SSE
lib/timeline.ts              按真实路程重新计算时间和松紧
```
