"use client";
import { useEffect, useState } from "react";
import DestinationView from "@/components/DestinationView";
import NewTrip from "@/components/NewTrip";
import SettingsModal, { aiStatus } from "@/components/Settings";
import { loadDestinations, loadSettings, saveDestinations, saveSettings, type ServerConfig, type Settings } from "@/lib/client";
import type { Destination } from "@/lib/types";

export default function Home() {
  const [list, setList] = useState<Destination[]>([]);
  const [cur, setCur] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>({ keyMode: "site", userKey: "", accessCode: "" });
  const [cfg, setCfg] = useState<ServerConfig | null>(null);
  const [showSet, setShowSet] = useState(false);
  const [side, setSide] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [warn, setWarn] = useState("");

  useEffect(() => {
    const l = loadDestinations();
    setList(l);
    setSettings(loadSettings());
    setCur(l[0]?.id ?? null);
    setLoaded(true);
    fetch("/api/config").then((r) => r.json()).then(setCfg).catch(() => setCfg(null));
  }, []);
  useEffect(() => {
    if (loaded && !saveDestinations(list)) setWarn("浏览器存储空间满了，最新的修改可能没有保存。可以删掉一些旧目的地。");
  }, [list, loaded]);

  const st = aiStatus(cfg, settings);
  const dest = list.find((x) => x.id === cur) || null;
  const upsert = (d: Destination) => setList((l) => (l.some((x) => x.id === d.id) ? l.map((x) => (x.id === d.id ? d : x)) : [d, ...l]));

  function remove(x: Destination) {
    if (!confirm(`删除“${x.title}”？删除后无法恢复（除非你之前备份过）。`)) return;
    setList((l) => l.filter((y) => y.id !== x.id));
    if (cur === x.id) setCur(null);
  }

  function exportAll() {
    const blob = new Blob([JSON.stringify(list, null, 1)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "tripmate-backup.json";
    a.click();
  }
  function importAll(f: File) {
    f.text().then((t) => {
      try {
        const arr = JSON.parse(t) as Destination[];
        if (!Array.isArray(arr)) throw 0;
        setList((l) => [...arr.filter((x) => !l.some((y) => y.id === x.id)), ...l]);
      } catch {
        setWarn("这个文件不是有效的备份。");
      }
    });
  }

  return (
    <div className={"shell" + (side ? " showSide" : "")}>
      <aside className="side" aria-label="我的目的地">
        <div className="top">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span className="brand" style={{ fontSize: 22 }}>TripMate</span>
            <button className="btn sm mbarClose" onClick={() => setSide(false)} style={{ display: side ? "inline-flex" : "none" }}>关闭</button>
          </div>
          <button className="btn acc" onClick={() => { setCur(null); setSide(false); }}>＋ 查一个新地方</button>
        </div>
        <div className="list">
          <div className="small mute" style={{ padding: "4px 10px" }}>我的目的地（{list.length}）</div>
          {list.map((x) => (
            <div key={x.id} className="destRow">
              <button className="dest" aria-current={x.id === cur} onClick={() => { setCur(x.id); setSide(false); }}>
                <b>{x.title}</b>
                <span className="small mute">{x.items.length} 个推荐 · 已选 {x.selection.ids.length}{x.plan ? " · 已排日程" : ""}</span>
              </button>
              <button className="destDel" aria-label={`删除 ${x.title}`} title="删除" onClick={() => remove(x)}>✕</button>
            </div>
          ))}
          {!list.length && <p className="small mute" style={{ padding: "0 10px" }}>还没有保存的目的地。查过的地方会自动保存在这里（只存在这台设备的浏览器里）。</p>}
        </div>
        <div className="foot">
          <button className="btn sm" onClick={() => setShowSet(true)} title={st.text}>
            <i className="dot" style={{ background: st.ok ? (st.demo ? "var(--warn)" : "var(--ok)") : "var(--bad)" }} /> AI 设置
          </button>
          <button className="btn sm" onClick={exportAll} disabled={!list.length}>备份</button>
          <label className="btn sm">恢复<input type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && importAll(e.target.files[0])} /></label>
        </div>
      </aside>

      <main className="main">
        <div className="mbar">
          <button className="btn sm" onClick={() => setSide(true)}>☰ 目的地</button>
          <span className="brand" style={{ fontSize: 18 }}>TripMate</span>
          <button className="btn sm" onClick={() => setShowSet(true)}><i className="dot" style={{ background: st.ok ? (st.demo ? "var(--warn)" : "var(--ok)") : "var(--bad)" }} /> AI</button>
        </div>
        {(st.demo || !st.ok) && cfg && (
          <div style={{ padding: "8px 16px", background: "var(--soft)", fontSize: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <span>{st.text}{st.demo ? "：推荐和日程会显示示例数据。" : "。"}</span>
            <button className="btn sm" onClick={() => setShowSet(true)}>去设置</button>
          </div>
        )}
        {warn && <div style={{ padding: "8px 16px", color: "var(--bad)", fontSize: 14 }}>{warn}</div>}
        {loaded && (dest ? (
          <DestinationView
            key={dest.id}
            dest={dest}
            settings={settings}
            ready={st.ok}
            onChange={upsert}
            onDelete={() => { setList((l) => l.filter((x) => x.id !== dest.id)); setCur(null); }}
            onNeedSettings={() => setShowSet(true)}
          />
        ) : (
          <NewTrip settings={settings} ready={st.ok} onCreated={(d) => { upsert(d); setCur(d.id); }} onNeedSettings={() => setShowSet(true)} />
        ))}
      </main>

      {showSet && (
        <SettingsModal cfg={cfg} settings={settings} onClose={() => setShowSet(false)} onSave={(s) => { setSettings(s); saveSettings(s); setShowSet(false); }} />
      )}
    </div>
  );
}
