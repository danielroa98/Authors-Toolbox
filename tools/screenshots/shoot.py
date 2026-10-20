"""Takes the screenshots listed in shots.json: `python3 shoot.py [name ...]` (run `node build.mjs` first).
Results go to shots/; `python3 finalize.py` trims and shrinks them into docs/wiki/images."""
import sys, json
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
SHOTS = json.load(open(HERE / "shots.json"))
only = sys.argv[1:]
(HERE / "shots").mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch()
    for name, cfg in SHOTS.items():
        if only and name not in only:
            continue
        pg = b.new_page(viewport={"width": cfg.get("w", 1440), "height": cfg.get("h", 900)}, device_scale_factor=cfg.get("scale", 1.5))
        logs = []
        pg.on("console", lambda m: logs.append(m.text))
        pg.on("pageerror", lambda e: logs.append("PAGEERROR " + str(e)))
        pg.goto((HERE / "index.html").as_uri())
        if cfg.get("body"):
            pg.evaluate(f"document.body.className = {json.dumps(cfg['body'])}")
        pg.evaluate(f"runScene({json.dumps(cfg['scene'])})")
        pg.wait_for_function("window.__done", timeout=15000)
        done = pg.evaluate("window.__done")
        if cfg.get("js"):
            pg.evaluate(cfg["js"]); pg.wait_for_timeout(150)
        out = HERE / "shots" / f"{name}.png"
        try:
            if cfg.get("clip"):
                pg.locator(cfg["clip"]).first.screenshot(path=str(out), timeout=4000)
            else:
                pg.screenshot(path=str(out), full_page=cfg.get("full", False))
        except Exception as e:
            print("SHOT FAILED", name, str(e)[:120])
        errs = [l for l in logs if "rror" in l or "NOTICE" in l]
        print(name, done[:200], errs[:3])
        pg.close()
    b.close()
