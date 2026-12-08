"use client";
import { useState } from "react";
import type { ServerConfig, Settings } from "@/lib/client";

export function aiStatus(cfg: ServerConfig | null, s: Settings): { ok: boolean; demo: boolean; text: string } {
  if (!cfg) return { ok: false, demo: false, text: "正在读取配置…" };
  if (s.keyMode === "user") {
    if (!cfg.userKeys) return { ok: false, demo: false, text: "这个网站没有开放使用自己的密钥" };
    if (!s.userKey) return { ok: false, demo: false, text: "还没填写你的 API 密钥" };
    return { ok: true, demo: false, text: "使用你自己的 API 密钥" };
  }
  if (!cfg.siteKey) return { ok: true, demo: true, text: "演示模式（网站未配置 API 密钥）" };
  if (cfg.accessCode && !s.accessCode) return { ok: false, demo: false, text: "使用网站额度需要访问口令" };
  return { ok: true, demo: false, text: "使用网站额度" };
}

export default function SettingsModal(props: { cfg: ServerConfig | null; settings: Settings; onSave: (s: Settings) => void; onClose: () => void }) {
  const [s, setS] = useState<Settings>(props.settings);
  const [show, setShow] = useState(false);
  const cfg = props.cfg;
  const keyOk = !s.userKey || /^sk-[A-Za-z0-9_\-]{16,}$/.test(s.userKey.trim());
  const kind = !s.userKey ? "" : s.userKey.startsWith("sk-ant-") ? "Claude" : "DeepSeek";
  return (
    <div className="modalBg" role="dialog" aria-modal="true" aria-labelledby="setTitle" onClick={props.onClose}>
      <div className="card modal" onClick={(e) => e.stopPropagation()}>
        <h2 id="setTitle" style={{ fontSize: 22 }}>AI 用量来源</h2>
        <p className="mute small" style={{ margin: 0 }}>
          追问、推荐和排日程由 AI 完成，支持 Claude 和 DeepSeek。你可以用网站的额度，或者填你自己的 API 密钥，费用记在你自己的账户上。
        </p>
        <div className="seg" role="group" aria-label="用量来源" style={{ alignSelf: "flex-start" }}>
          <button aria-pressed={s.keyMode === "site"} onClick={() => setS({ ...s, keyMode: "site" })}>网站额度</button>
          <button aria-pressed={s.keyMode === "user"} onClick={() => setS({ ...s, keyMode: "user" })} disabled={cfg ? !cfg.userKeys : false}>我自己的 API 密钥</button>
        </div>

        {s.keyMode === "site" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {cfg && !cfg.siteKey && <p className="small" style={{ margin: 0 }}>这个网站还没有配置 API 密钥，所以现在是<b>演示模式</b>：推荐和日程都是示例数据。想用真实 AI，请切换到“我自己的 API 密钥”。</p>}
            {cfg?.accessCode && (
              <label className="field">
                访问口令（问网站管理员要）
                <input className="input" value={s.accessCode} onChange={(e) => setS({ ...s, accessCode: e.target.value })} autoComplete="off" />
              </label>
            )}
            {cfg?.siteKey && !cfg.accessCode && <p className="small mute" style={{ margin: 0 }}>网站已配置额度，可以直接使用。</p>}
          </div>
        )}

        {s.keyMode === "user" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label className="field">
              API 密钥（Claude 以 sk-ant- 开头，DeepSeek 以 sk- 开头）
              <div style={{ display: "flex", gap: 6 }}>
                <input className="input" type={show ? "text" : "password"} value={s.userKey} onChange={(e) => setS({ ...s, userKey: e.target.value.trim() })} placeholder="sk-..." autoComplete="off" spellCheck={false} />
                <button className="btn" onClick={() => setShow(!show)}>{show ? "隐藏" : "显示"}</button>
              </div>
            </label>
            {!keyOk && <span className="small" style={{ color: "var(--bad)" }}>格式看起来不对，API 密钥应以 sk- 开头。</span>}
            {keyOk && kind && <span className="small" style={{ color: "var(--ok)" }}>识别为 {kind} 密钥</span>}
            <ul className="small mute" style={{ margin: 0, paddingLeft: 18 }}>
              <li>DeepSeek 密钥在 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">platform.deepseek.com</a> 创建；Claude 密钥在 <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer">platform.claude.com</a> 创建。两者都是按用量计费，需要先充值。</li>
              <li>密钥只保存在这台设备的浏览器里，每次请求时通过网站服务器转发给对应的 AI 服务，服务器不会保存。</li>
              <li>建议只充值少量金额或设置消费上限；不用时可以随时删除密钥。</li>
            </ul>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          {s.userKey && <button className="btn" onClick={() => setS({ ...s, userKey: "" })}>清除密钥</button>}
          <button className="btn" onClick={props.onClose}>取消</button>
          <button className="btn pri" disabled={!keyOk} onClick={() => props.onSave({ ...s, userKey: s.userKey.trim() })}>保存</button>
        </div>
        {cfg && <p className="small mute" style={{ margin: 0 }}>网站额度使用的模型：{cfg.siteKey ? cfg.model : "未配置"}{cfg.googleServer ? "" : " · 服务器未配置 Google 密钥：地点用 AI 估算坐标，路线为直线估算"}</p>}
      </div>
    </div>
  );
}
