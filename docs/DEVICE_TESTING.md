# Testing on every device

Authors Toolbox has to work wherever Obsidian does: Windows, macOS, Linux, iPhone, iPad and Android.
Most of that is checked automatically; a few things need a person with a real device.

## What the automatic checks cover

| Check | Where | What it catches |
| --- | --- | --- |
| `npm test` (guard) | every push | Node or Electron code in the release bundle (it would build, then fail on mobile) |
| `npm test` (sandbox) | every push | the bundle loading in a context with no `require`, `process` or `Buffer`, as a phone, tablet and desktop |
| `npm test` (platform switch) | every push | features that behave differently by device |
| Layout check | every push (CI) | content overflowing its panel, tap targets under 44 px, in Chromium and WebKit at phone, tablet and desktop sizes |

Run the layout check yourself: `cd tools/screenshots && node build.mjs && python3 check_layout.py`
(add `--shots` to save a picture of each failure to `tools/screenshots/layout/`).

## What needs a real device

Before a release, on at least one phone or tablet (iOS or Android):

1. Install the beta (below) and open the writing panel; switch through every tab.
2. Open Settings → Authors Toolbox → **This device** and check the lines match what the device can do.
3. Save a draft, open the Revision page, and export a manuscript; the file picker and the share sheet are the parts most likely to differ.
4. Turn the device sideways and back; nothing should be cut off.

## Beta builds

Tag `1.11.0-beta.1` (the manifest version plus `-beta.N`). The release workflow publishes it as a **pre-release**, so
nobody gets it unless they install it on purpose with [BRAT](https://github.com/TfTHacker/obsidian42-brat) by giving it the repository name.
Releases without `-beta` work as before.

## Reporting a problem

Open a **Device report** issue; it asks for the "This device" block from the settings page.
