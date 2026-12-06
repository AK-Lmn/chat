"""Screenshot of the emulator + list of visible elements.
Usage: python3 scripts/android/screen.py <dir> <NN>
Saves <dir>/<NN>.png at HALF size (cheaper to read) and prints each element
with its centre in REAL screen pixels, ready for `adb shell input tap X Y`.
Also prints crashes logged since the previous call, and an accessibility check
(controls with no name, touch targets under 48 dp) when the screen fails it."""
import io, os, re, subprocess, sys, tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import a11y  # noqa: E402


def adb(*a, raw=False):
    r = subprocess.run(["adb", *a], capture_output=True, timeout=60)
    return r.stdout if raw else r.stdout.decode("utf-8", "replace")


def allowed_roots():
    roots = [Path.cwd().resolve()]
    if os.environ.get("RUNNER_TEMP"):
        roots.append(Path(os.environ["RUNNER_TEMP"]).resolve())
    return roots


def safe_out(dir_arg, name_arg):
    # Both arguments come from the agent's tool call: keep every write inside the
    # working directory or $RUNNER_TEMP and strip anything path-like from the name.
    out = Path(dir_arg).resolve()
    if not any(out == r or r in out.parents for r in allowed_roots()):
        sys.exit("screen.py: <dir> must be inside the working directory or $RUNNER_TEMP")
    name = re.sub(r"[^0-9A-Za-z_-]", "", name_arg)[:16] or "00"
    return out, name


out, nn = safe_out(sys.argv[1], sys.argv[2])
out.mkdir(parents=True, exist_ok=True)
png = adb("exec-out", "screencap", "-p", raw=True)
png = png[png.find(b"\x89PNG"):] if b"\x89PNG" in png else png  # foldables print a warning first
img = Image.open(io.BytesIO(png)).convert("RGB")
w, h = img.size
# 64 colours keeps text and layout readable at a third of the size: every screenshot is sent with each turn of the agent
img.resize((w // 2, h // 2)).convert("P", palette=Image.ADAPTIVE, colors=64).save(out / f"{nn}.png", optimize=True)
print(f"screenshot: {out}/{nn}.png (screen {w}x{h}; image is half size: multiply positions read on it by 2)")
adb("shell", "uiautomator", "dump", "/sdcard/ui.xml")
xml = adb("exec-out", "cat", "/sdcard/ui.xml")
try:
    root = ET.fromstring(xml[xml.find("<"):])
except ET.ParseError:
    root = ET.Element("hierarchy")
nodes = list(root.iter("node"))
for n in nodes:
    text, desc = (n.get("text") or "").strip(), (n.get("content-desc") or "").strip()
    edit = n.get("class", "").endswith("EditText")
    b = re.findall(r"\d+", n.get("bounds", ""))
    if not (text or desc or edit) or len(b) != 4:
        continue
    x1, y1, x2, y2 = map(int, b)
    kind = "field" if edit else ("button" if n.get("clickable") == "true" else "text")
    print(f"- {kind} \"{(text or desc)[:70]}\" centre=({(x1 + x2) // 2},{(y1 + y2) // 2})")
try:
    memo = Path(os.environ.get("RUNNER_TEMP") or tempfile.mkdtemp(prefix="flisk-screen-")) / "density_dpi"
    if not memo.exists():
        dpi = re.findall(r"\d+", adb("shell", "wm", "density"))
        memo.write_text(dpi[-1] if dpi else "160")  # last one = override, if any
    check = a11y.android(root, int(memo.read_text()), w, h)
    if check:
        print(check)
except Exception:  # the check must never break seeing the screen
    pass
crash = adb("logcat", "-d", "-b", "crash") + adb("logcat", "-d", "AndroidRuntime:E", "ReactNativeJS:E", "*:S")
adb("logcat", "-c")
lines = [x for x in crash.splitlines() if x.strip() and not x.startswith("-----")]
if lines:
    print("ERRORS SINCE LAST SCREENSHOT:\n" + "\n".join(lines[-15:]))
