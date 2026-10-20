# Screenshot studio

Draws the plugin's real screens in a browser, using a stand-in for the Obsidian API (`shim.js`, `app.js`) and sample notes (`vault/`), so the wiki images and the layout checks never use a real vault. Not part of the release.

```bash
cd tools/screenshots
npm ci && node build.mjs                  # bundle the scenes with the plugin's sources
pip install playwright && playwright install chromium webkit
python3 shoot.py [name ...]               # screenshots listed in shots.json → shots/
python3 finalize.py [name ...]            # trim and shrink into docs/wiki/images
python3 check_layout.py [scene ...]       # overflow and 44 px tap targets on phone, tablet and desktop
```

Add a scene in `entry.js` (a function that boots the plugin and opens a screen), then an entry in `shots.json` and, for the layout check, in `SCENES` of `check_layout.py`.
