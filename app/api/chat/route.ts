import { demoChat } from "@/lib/demo";
import { chatSchema } from "@/lib/schemas";
import { friendlyError, resolveKey, structured, today } from "@/lib/server";
import type { ChatMessage, ChatTurnResult } from "@/lib/types";

export const maxDuration = 120;

const SYSTEM = `你是一位旅行规划助手。用户想知道某个地方有什么好玩的。你要用尽量少的追问，弄清推荐范围，然后整理出旅行简报（brief）。
需要弄清的信息：目的地（具体到城市或地区）、大概日期或季节、几个人以及关系、兴趣偏好、节奏（轻松/适中/紧凑）、预算、交通方式（是否自驾）、大概住在哪一带。
规则：
- 每轮最多问 3 个最关键的问题；总共最多问 2 轮。用户已经说过的不要再问。
- 如果用户第一句话已经足够明确，或者已经问过一轮，就直接 ready=true，questions 为空。
- 每个问题给 3–5 个简短选项（用户也可以自己输入）；allowMultiple 表示可以多选。
- reply：一两句自然、友好的中文。
- brief 每次都要填你目前最好的推测：centerLat/centerLng 是目的地中心坐标；日期用 YYYY-MM-DD，不知道就填空字符串；interests 是中文短词；currency 是当地货币代码（如 JPY、EUR）。
- 如果用户说的地方很模糊（比如“日本”），先问具体想去哪个城市或地区。
今天的日期是 ${today()}。`;

export async function POST(req: Request) {
  const k = resolveKey(req);
  if (k instanceof Response) return k;
  const { messages } = (await req.json()) as { messages: ChatMessage[] };
  const turns = messages.filter((m) => m.role === "user").length;
  if (k.mode === "demo") return Response.json(demoChat(turns));
  try {
    const out = await structured<ChatTurnResult>({
      apiKey: k.key,
      system: SYSTEM,
      messages: messages.slice(-12).map((m) => ({ role: m.role, content: m.content || "（空）" })),
      schema: chatSchema,
      maxTokens: 3000,
      effort: "low",
    });
    if (turns >= 3) out.ready = true; // never interrogate forever
    if (out.ready) out.questions = [];
    return Response.json(out);
  } catch (e) {
    return Response.json({ error: "claude", message: friendlyError(e) }, { status: 500 });
  }
}
