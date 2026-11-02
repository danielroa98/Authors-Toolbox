"""Layout checks on three device sizes: `python3 check_layout.py [--engines chromium,webkit] [--shots] [scene ...]`
(run `node build.mjs` first). Exits with 1 when something fails.

For every scene and every device it checks, inside what the plugin draws:
  - nothing makes the page scroll sideways, and nothing is cut off at the right edge of its panel;
  - on phones and tablets, anything you tap is at least 44 px high and wide (Apple's and Google's guidance),
    except inline text links.
WebKit (Safari's engine) is the closest stand-in for iPhone and iPad; it is used when it is installed.
"""
import sys, json, argparse
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent

DEVICES = {
    "phone": {"w": 375, "h": 667, "body": "is-phone is-mobile", "touch": True},
    "tablet": {"w": 768, "h": 1024, "body": "is-tablet is-mobile", "touch": True},
    "desktop": {"w": 1280, "h": 800, "body": "", "touch": False},
}
# Scenes drawn in the side panel; the others fill the main area (or are windows over it).
PANEL = {"stats", "outline", "style", "check", "script", "scenes", "cast", "notes", "poem", "sonnet", "scansion", "revise", "sprinting"}
SCENES = ["stats", "outline", "style", "check", "script", "scenes", "cast", "notes", "poem", "scansion", "revise",
          "export", "habits", "habitsworks", "habitsideas", "status", "idea", "sprint", "genre", "revision", "draftmodal",
          "submissions", "submitmodal", "contestexport", "csvmodal"]
MIN_TARGET = 44

JS = """
(args) => {
  const [touch, minTarget] = args;
  const out = [];
  const roots = [...document.querySelectorAll('.sidebar-content, .main-content, .modal')].filter((e) => e.getClientRects().length);
  const name = (e) => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).slice(0, 2).join('.') : '') + ((e.textContent || '').trim() ? ' "' + e.textContent.trim().slice(0, 24) + '"' : '');
  const scrollsX = (e) => { for (let p = e; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll') return true; } return false; };
  if (document.documentElement.scrollWidth > window.innerWidth + 1) out.push(['page scrolls sideways', document.documentElement.scrollWidth + ' > ' + window.innerWidth]);
  for (const r of roots) {
    const rr = r.getBoundingClientRect();
    if (r.scrollWidth > r.clientWidth + 1 && getComputedStyle(r).overflowX === 'visible') out.push(['panel wider than itself', name(r) + ' ' + r.scrollWidth + ' > ' + r.clientWidth]);
    for (const e of r.querySelectorAll('[class*="at-"], [class*="at-"] *')) {
      if (!e.getClientRects().length) continue;
      const b = e.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      if (b.right > rr.right + 1 && !scrollsX(e)) out.push(['cut off at the right edge', name(e) + ' by ' + Math.round(b.right - rr.right) + ' px']);
    }
  }
  if (touch) {
    const sel = 'button:not(.at-link), select, input:not([type=hidden]):not([type=range]), summary, [role=button], .at-item, .at-orow, .at-chip, .at-tab, .at-h-row.is-link';
    for (const r of roots) for (const e of r.querySelectorAll(sel)) {
      if (!e.getClientRects().length) continue;
      if (!e.matches('[class*="at-"]')) continue; // only what the plugin draws; Obsidian styles its own controls
      const cs = getComputedStyle(e);
      if (cs.visibility === 'hidden' || cs.pointerEvents === 'none' || e.disabled) continue;
      const b = e.getBoundingClientRect();
      if (b.height < minTarget - 0.5 || b.width < minTarget - 0.5) out.push(['small tap target', name(e) + ' ' + Math.round(b.width) + 'x' + Math.round(b.height)]);
    }
  }
  return out;
}
"""

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("scenes", nargs="*")
    ap.add_argument("--engines", default="chromium,webkit")
    ap.add_argument("--shots", action="store_true", help="save a screenshot of every failing scene to layout/")
    ap.add_argument("--min", type=int, default=MIN_TARGET)
    a = ap.parse_args()
    scenes = a.scenes or SCENES
    failures = []
    with sync_playwright() as p:
        for eng in a.engines.split(","):
            try:
                browser = getattr(p, eng).launch()
            except Exception as e:
                print(f"[{eng}] not available here, skipped ({str(e).splitlines()[0][:80]})")
                continue
            for dev, cfg in DEVICES.items():
                for sc in scenes:
                    ctx = browser.new_context(viewport={"width": cfg["w"], "height": cfg["h"]}, has_touch=cfg["touch"], is_mobile=cfg["touch"] and eng != "firefox")
                    pg = ctx.new_page()
                    errs = []
                    pg.on("pageerror", lambda e: errs.append(str(e)))
                    pg.goto((HERE / "index.html").as_uri())
                    body = cfg["body"]
                    if dev == "phone":
                        body = ("phone " if sc in PANEL else "phone-main ") + body + " tall"
                    elif sc not in PANEL and dev != "desktop":
                        body = body + " tall"
                    pg.evaluate(f"document.body.className = {json.dumps(body)}")
                    pg.evaluate(f"runScene({json.dumps(sc)})")
                    pg.wait_for_function("window.__done", timeout=20000)
                    done = pg.evaluate("window.__done")
                    if done != "ok":
                        failures.append((eng, dev, sc, "scene error", done[:120]))
                    else:
                        found = pg.evaluate(JS, [cfg["touch"], a.min])
                        seen = set()
                        for kind, what in found:
                            if (kind, what) in seen: continue
                            seen.add((kind, what))
                            failures.append((eng, dev, sc, kind, what))
                        if found and a.shots:
                            d = HERE / "layout"; d.mkdir(exist_ok=True)
                            pg.screenshot(path=str(d / f"{eng}-{dev}-{sc}.png"), full_page=True)
                    for e in errs:
                        failures.append((eng, dev, sc, "page error", e[:120]))
                    ctx.close()
            browser.close()
    if not failures:
        print("layout: all scenes fit on phone, tablet and desktop")
        return 0
    worst = {}
    for eng, dev, sc, kind, what in failures:
        key = what.split(" ")[0] if kind != "small tap target" else what.split(" ")[0]
        worst.setdefault((kind, key), []).append(f"{eng}/{dev}/{sc}")
    for (kind, what), where in sorted(worst.items()):
        print(f"{kind}: {what}\n    {len(where)}x, e.g. {', '.join(where[:3])}")
    print(f"\n{len(failures)} problem(s)")
    return 1

if __name__ == "__main__":
    sys.exit(main())
