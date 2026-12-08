# TripMate · AI 旅行规划网站

说一句“帮我查查 XX 有什么好玩的”，AI 先问你几个问题，然后联网查最新信息，生成一整套推荐（分类、详细介绍、地图标点）。每个目的地单独保存在左侧列表里。打开一个目的地，勾选想去的地方、选好日期，AI 会排出每天的日程，Google 地图会画出每天的路线，并标出哪天太赶。

## 功能

- 任何城市或地区都能查。AI 会追问时间、同行的人、兴趣和节奏，最多两轮。
- 推荐通过 Claude 联网搜索生成，每个地点都用 Google Places 校准坐标，并附 Google 评分和地图链接。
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
- 数据只存在浏览器里，可以备份和恢复成 JSON 文件。

## AI 用谁的额度

网站支持两种方式，访客在“AI 设置”里选择：

1. **网站额度**：用部署者在服务器上配置的 `ANTHROPIC_API_KEY`，费用由部署者承担。可以设置 `ACCESS_CODE`，只有知道访问码的人才能用。
2. **自己的 API 密钥**：访客填入自己的 Claude API 密钥（`sk-ant-...`），从 https://platform.claude.com/settings/keys 获取。
   - 密钥只保存在访客自己的浏览器里，每次请求时随请求转发给 Anthropic。
   - 服务器不保存，也不记录。
   - 建议在 Claude Console 里给这个密钥设置消费上限。

> 不支持“登录 Claude 账户、使用 Pro/Max 订阅额度”。Anthropic 不允许第三方网站这样使用个人订阅，只能用 API 密钥。

服务器上既没有密钥、访客也没填密钥时，网站会进入**演示模式**，显示蒙特利尔的示例数据，方便先看效果。

## 部署（Vercel，约 20 分钟）

### 1. Google Cloud（地图、地点、路线）

1. 打开 https://console.cloud.google.com ，新建一个项目，并绑定结算账户（Google Maps 每月有免费额度）。
2. 在“API 和服务 → 库”里启用这三个：
   - **Maps JavaScript API**
   - **Places API (New)**
   - **Routes API**
3. 在“凭据”里创建**两个** API 密钥：
   - **浏览器密钥**：应用限制选“HTTP 引荐来源”，填 `https://你的域名/*`，以及本地调试用的 `http://localhost:3000/*`；API 限制只勾 Maps JavaScript API。这个密钥填入 `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY`。
   - **服务器密钥**：API 限制勾 Places API (New) 和 Routes API。这个密钥填入 `GOOGLE_SERVER_API_KEY`。**不要**把它填进任何 `NEXT_PUBLIC_` 变量。
4. （可选）在“Google Maps 平台 → 地图管理”里新建一个 Map ID（JavaScript、矢量），填入 `NEXT_PUBLIC_GOOGLE_MAP_ID`。不填会使用默认的 `DEMO_MAP_ID`，也能正常显示。
5. 建议在“结算 → 预算和提醒”里设置一个预算提醒。

### 2. Anthropic（可选，用于网站额度模式）

在 https://platform.claude.com 创建 API 密钥，填入 `ANTHROPIC_API_KEY`，并设置每月消费上限。如果只打算让访客使用自己的密钥，这一步可以不做。

### 3. 部署到 Vercel

1. 把这个文件夹推到一个 GitHub 仓库（`.env` 已在 `.gitignore` 里）。
2. 在 https://vercel.com 选择 “Add New → Project”，导入这个仓库，Framework 会自动识别为 Next.js。
3. 在 “Environment Variables” 里按 `.env.example` 填写变量，然后点 Deploy。
4. 部署完成后，把 Vercel 给的域名加进 Google 浏览器密钥的引荐来源列表。

> 生成推荐和规划日程通常需要 1–3 分钟，代码里已设置 `maxDuration = 300`。Vercel 免费版（Hobby）启用 Fluid Compute 后支持 300 秒；如果遇到超时，请检查项目设置里的 Functions → Max Duration。

### 本地运行

```bash
npm install
cp .env.example .env.local   # 填入密钥；全部不填就是演示模式
npm run dev                  # 打开 http://localhost:3000
```

## 环境变量

| 变量 | 说明 |
|---|---|
| `ANTHROPIC_API_KEY` | 网站自己的 Claude 密钥（可选） |
| `CLAUDE_MODEL` | 默认 `claude-sonnet-5-5`；想更省钱可以换成 `claude-haiku-5-5` |
| `ACCESS_CODE` | 设置后，使用网站额度需要输入这个访问码 |
| `ALLOW_USER_KEYS` | 默认 `true`，允许访客使用自己的密钥 |
| `NEXT_PUBLIC_GOOGLE_MAPS_API_KEY` | 浏览器地图密钥（限制引荐来源） |
| `NEXT_PUBLIC_GOOGLE_MAP_ID` | 可选 |
| `GOOGLE_SERVER_API_KEY` | 服务器端 Places 和 Routes 密钥 |
| `PLACES_DETAIL_LEVEL` | `pro`（默认，不含评分，更便宜）或 `enterprise`（含 Google 评分） |

## 大概花多少钱

以下是粗略估算，以官方价格页为准。

- **生成一个目的地**：Claude 约 8 次网页搜索（每 1000 次 $10，约 $0.08），加上生成内容，用 Sonnet 合计约 $0.2–0.5。另外有 30–60 次 Places 查询，大多在 Google 每月免费额度内。
- **规划一次日程**：Claude 约 $0.05–0.15，外加每天 1 次到几次 Routes 请求。
- **地图显示**：Maps JavaScript API 按地图加载次数计费，同样有每月免费额度。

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
