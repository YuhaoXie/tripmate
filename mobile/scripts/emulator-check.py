#!/usr/bin/env python3
"""CI smoke test: drive the installed app on an emulator by tapping on-screen text, save screenshots."""
import os, re, subprocess, sys, time

OUT = sys.argv[1] if len(sys.argv) > 1 else "shots"
os.makedirs(OUT, exist_ok=True)
log = open(os.path.join(OUT, "steps.txt"), "w")


def adb(*a, out=None):
    return subprocess.run(["adb", *a], stdout=out or subprocess.PIPE, stderr=subprocess.STDOUT, timeout=120)


def shot(name):
    with open(os.path.join(OUT, f"{name}.png"), "wb") as f:
        adb("exec-out", "screencap", "-p", out=f)
    log.write(f"shot {name}\n")


def nodes():
    adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
    xml = adb("shell", "cat", "/sdcard/ui.xml").stdout.decode("utf-8", "ignore")
    res = []
    for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?content-desc="([^"]*)"[^>]*?bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', xml):
        t, d, x1, y1, x2, y2 = m.group(1), m.group(2), *map(int, m.groups()[2:])
        res.append((t, d, (x1 + x2) // 2, (y1 + y2) // 2))
    return res


def tap(label, exact=False, desc=False, wait=3.0, nth=0):
    for _ in range(3):
        def ok(v):
            return v == label if exact else (v.startswith(label) if desc else label in v)
        hits = [n for n in nodes() if ok(n[1] if desc else n[0])]
        if len(hits) > nth:
            _, _, x, y = hits[nth]
            adb("shell", "input", "tap", str(x), str(y))
            log.write(f"tap {label!r} at {x},{y}\n")
            time.sleep(wait)
            return True
        time.sleep(2)
    log.write(f"NOT FOUND {label!r}\n")
    return False


# Location for the "现在去哪玩" mode: enable it, grant the permission, give the emulator a GPS fix (Montreal).
adb("shell", "cmd", "location", "set-location-enabled", "true")
adb("shell", "pm", "grant", "com.yuhaoxie.tripmate", "android.permission.ACCESS_FINE_LOCATION")
adb("shell", "pm", "grant", "com.yuhaoxie.tripmate", "android.permission.ACCESS_COARSE_LOCATION")
adb("shell", "pm", "grant", "com.yuhaoxie.tripmate", "android.permission.POST_NOTIFICATIONS")
for _ in range(3):
    adb("emu", "geo", "fix", "-73.5772", "45.5048")
    time.sleep(1)

# Launch and wait until the home screen is really up (a cold emulator can take a while).
for attempt in range(8):
    adb("shell", "am", "start", "-n", "com.yuhaoxie.tripmate/.MainActivity")
    time.sleep(12)
    if any("规划一次旅行" in n[0] for n in nodes()):
        break
    log.write(f"home not ready (attempt {attempt + 1})\n")
shot("1-home")
tap("规划一次旅行")
shot("2-new")
hits = [n for n in nodes() if n[0].startswith("比如：帮我查查")]
if hits:
    adb("shell", "input", "tap", str(hits[0][2]), str(hits[0][3]))
    time.sleep(3)
    shot("2b-keyboard")  # the input must stay visible above the keyboard
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
tap("帮我查查京都有什么好玩的", exact=True, wait=4)
shot("3-questions")
tap("跳过，直接推荐", wait=6)
shot("4-recs")
for i in range(4):
    tap("选择 ", desc=True, wait=1.0)  # each tap selects the next unselected item ("取消选择 …" no longer matches)
    adb("shell", "input", "swipe", "160", "560", "160", "160", "500")
    time.sleep(1.5)
shot("5-selected")
time.sleep(8)  # the map sits above the list on the 推荐和地图 tab
shot("6-map")
if not any(n[0] == "日程" for n in nodes()):  # the app closed (e.g. a map crash): reopen the destination
    adb("shell", "am", "start", "-n", "com.yuhaoxie.tripmate/.MainActivity")
    time.sleep(6)
    shot("6b-reopened")
    tap("蒙特利尔", exact=True, wait=3)
tap("日程", exact=True, wait=2)
# The button is below the fold on small screens: scroll until it shows.
for _ in range(3):
    if tap("AI 规划日程", wait=6):
        break
    adb("shell", "input", "swipe", "160", "560", "160", "200", "400")
    time.sleep(1)
shot("7-plan")
adb("shell", "input", "swipe", "160", "560", "160", "120", "400")
time.sleep(2)
shot("8-plan-scrolled")
# 大交通和住宿 is at the top of the 日程 tab now.
adb("shell", "input", "swipe", "160", "200", "160", "700", "300")
adb("shell", "input", "swipe", "160", "200", "160", "700", "300")
time.sleep(1)
hits = [n for n in nodes() if n[0].startswith("比如：蒙特利尔")]
if hits:
    adb("shell", "input", "tap", str(hits[0][2]), str(hits[0][3]))
    time.sleep(1)
    adb("shell", "input", "text", "Toronto")
    time.sleep(1)
    adb("shell", "input", "keyevent", "4")
    time.sleep(1)
tap("查交通和住宿", wait=6)
shot("8b-travel")
tap("导出 PDF", exact=True, wait=2)
shot("9-pdf-menu")
tap("日程", exact=True, wait=8, nth=1) or tap("推荐清单", exact=True, wait=8)
shot("10-pdf-share")
# Switch to 高德 in settings and look at the same map.
adb("shell", "input", "keyevent", "4")  # close the share sheet
time.sleep(2)
tap("‹", exact=True, wait=2)
tap("设置", exact=True, wait=3)
tap("高德", exact=True, wait=3)
shot("11-amap-consent")
tap("同意并继续", wait=3)
tap("完成", exact=True, wait=2)
tap("蒙特利尔", exact=True, wait=3)
tap("推荐和地图", wait=12)
shot("12-amap-map")
tap("所有天", wait=8)
shot("13-amap-routes")

pid = adb("shell", "pidof", "com.yuhaoxie.tripmate").stdout.decode().strip()
# P 人模式: "现在去哪玩" from the home screen.
for _ in range(4):
    if any("现在去哪玩" in n[0] for n in nodes()):
        break
    adb("shell", "input", "keyevent", "4")
    time.sleep(2)
adb("emu", "geo", "fix", "-73.5772", "45.5048")
tap("现在去哪玩", wait=3)
tap("While using the app", wait=2)
for i in range(6):
    adb("emu", "geo", "fix", "-73.5772", "45.5048")
    time.sleep(4)
    texts = [n[0] for n in nodes()]
    if not any("正在定位" in t for t in texts):
        break
log.write("now screen texts: " + " | ".join(t for t in texts if t)[:600] + "\n")
shot("20-now-questions")
if any("定位超时" in t or "没有定位权限" in t for t in texts):
    # No GPS on this emulator: use the "type where you are" fallback, as a user indoors would.
    hits = [n for n in nodes() if n[0].startswith("输入你在哪里") or n[0].startswith("不对？")]
    log.write(f"typing a place, field hits: {hits[:1]}\n")
    if hits:
        adb("shell", "input", "tap", str(hits[0][2]), str(hits[0][3]))
        time.sleep(2)
        adb("shell", "input", "text", "Place%sdes%sArts%sMontreal")
        time.sleep(2)
        shot("20b-typed")
        log.write("after typing: " + " | ".join(n[0] for n in nodes() if n[0])[:300] + "\n")
        tap("确定", exact=True, wait=8)
        log.write("after confirm: " + " | ".join(n[0] for n in nodes() if n[0])[:300] + "\n")
        shot("20c-located")
        if "mInputShown=true" in adb("shell", "dumpsys", "input_method").stdout.decode("utf-8", "ignore"):
            adb("shell", "input", "keyevent", "4")  # hide the keyboard
            time.sleep(1)
for _ in range(3):
    adb("shell", "input", "swipe", "160", "560", "160", "120", "400")
    time.sleep(1)
tap("给我一条路线", wait=15)
shot("21-now-route")
tap("换一个", exact=True, wait=2)
shot("22-now-swap")
adb("shell", "input", "keyevent", "4")
time.sleep(1)
tap("地图和地点", wait=10)
shot("23-now-map")
# Update screen: open it from settings.
adb("shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", "tripmate:///update", "com.yuhaoxie.tripmate")
time.sleep(8)
shot("24-update")

with open(os.path.join(OUT, "logcat.txt"), "wb") as f:
    adb("logcat", "-d", "-b", "crash", out=f)
    if pid:
        adb("logcat", "-d", f"--pid={pid}", out=f)
with open(os.path.join(OUT, "maps.txt"), "wb") as f:
    adb("logcat", "-d", "-t", "20000", out=f)
subprocess.run(f"grep -iE 'maps|amap|autonavi|authoriz|api key|apikey|INVALID|gaode' {os.path.join(OUT, 'maps.txt')} | tail -300 > {os.path.join(OUT, 'maps-filtered.txt')}; rm {os.path.join(OUT, 'maps.txt')}", shell=True)
crash = subprocess.run("grep -E 'FATAL EXCEPTION|AndroidRuntime: |ReactNativeJS.*Error' " + os.path.join(OUT, "logcat.txt") + " | head -40", shell=True, capture_output=True, text=True).stdout
open(os.path.join(OUT, "crash.txt"), "w").write(crash or "no crash found\n")
log.close()
print(open(os.path.join(OUT, "steps.txt")).read())
print(crash or "no crash found")
