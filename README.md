<div align="center">

# 🛡️ NyxBlock

**A lightweight, overpowered Manifest V3 ad & tracker shield built with TypeScript and zero runtime dependencies.**

[![Release](https://img.shields.io/github/v/release/triprnmaji/nyxblock?style=flat-square&label=release&color=F0544F)](https://github.com/triprnmaji/nyxblock/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/triprnmaji/nyxblock/total?style=flat-square&logo=github&label=downloads&color=0EA5E9)](https://github.com/triprnmaji/nyxblock/releases)
[![Manifest](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)](public/manifest.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)
[![Bundler](https://img.shields.io/badge/esbuild-0.25-FFCF00?style=flat-square&logo=esbuild&logoColor=black)](build.mjs)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg?style=flat-square)](LICENSE)
[![Privacy](https://img.shields.io/badge/telemetry-zero%20data%20collected-10B981?style=flat-square)](#privacy--security)

[Features](#features) •
[Architecture](#architecture) •
[Filter Subscriptions](#filter-subscriptions) •
[Installation](#installation) •
[Development](#development) •
[License](#license)

</div>

---

## Overview

**NyxBlock** combines Chrome's native `declarativeNetRequest` (DNR) engine with a dual-world (`MAIN` + `ISOLATED`) runtime shield, an Adblock/uBO filter compiler, an interactive Shadow DOM Element Picker & Zapper, and a real-time Side Panel logger.

Everything runs **100% locally** inside your browser—no telemetry, no external backend, and no remote code execution.

---

## Features

| Module | What It Does |
| :--- | :--- |
| **Hybrid DNR Engine** | Combines 5 static rulesets (`core_ads`, `id_judol`, `youtube`, `spotify`, `privacy_params`) with a dynamic compiler supporting up to **28,000 network rules** and **900 RE2-safe regex rules**, plus local surrogate redirects (`noop.js`, `noop.css`, `noop.json`, `noop-vast.xml`, `1x1.gif`) to prevent anti-adblock `ERR_BLOCKED_BY_CLIENT` detection. |
| **YouTube Overpower Shield** | Intercepts `ytInitialPlayerResponse`, `JSON.parse`, and `Response.prototype.json` in `MAIN` world at `document_start` to strip `adPlacements`, `playerAds`, and `adSlots`. Includes auto-mute, fast-forward, auto-skip fallback, and anti-adblock prompt dismissal. |
| **Spotify Web Shield** | Blocks `/ad-logic/`, `/ads/`, and `gabo-receiver-service` telemetry on `open.spotify.com` without breaking `spclient.wg.spotify.com`, with automatic audio-ad mute/fast-forward and volume restoration. |
| **Anti-Judol & Anti-Popunder** | Guards `window.open` with a safe allowlist for OAuth/social hosts, neutralizes full-screen clickjacking overlays, cleans heuristic gambling/slot DOM banners, and stubs ad-probe `fetch` checks & `canRunAds` bait. |
| **Procedural Cosmetic Engine** | Compiles standard (`site.com##.ads`), exception (`#@#`), and procedural rules (`:has-text(...)`, `:upward(n)`, `:remove()`). |
| **Element Picker & Zapper** | Launches an isolated Shadow DOM HUD (`Pick` mode previews live match counts before saving a permanent rule; `Zap` mode removes annoying elements immediately for the current session). |
| **Per-Site Modes & Live Logger** | Toggle **Strict**, **Balanced**, or **Off** per hostname from the popup, and open the **Side Panel Live Logger** (`onRuleMatchedDebug`) to inspect blocked requests and allow/block domains in one click. |

---

## Architecture

```mermaid
flowchart LR
    Page["Web Page (MAIN World)<br/>main-shield.ts"] -->|"JSON & Fetch Intercept<br/>Popunder & Media Guard"| SW["Service Worker<br/>service-worker.ts"]
    DOM["DOM (ISOLATED World)<br/>cosmetic-engine.ts + element-picker.ts"] -->|"Procedural & CSS Hiding<br/>Shadow DOM HUD"| SW
    SW -->|"Static + Dynamic Rules"| DNR["Chrome DNR Engine<br/>Up to 28K Rules + Surrogates"]
    Compiler["Filter Parser & Updater<br/>filter-parser.ts + list-updater.ts"] -->|"RE2-Validated Rules"| DNR
    DNR -->|"onRuleMatchedDebug"| UI["Popup / Control Deck / Live Logger<br/>src/ui/*"]
```

---

## Filter Subscriptions

NyxBlock ships with **10 curated filter lists** (auto-refreshed every 12 hours via `chrome.alarms`), plus support for custom subscription URLs, custom rules, and JSON config backup/restore in the Control Deck (`options.html`).

<details>
<summary><strong>View built-in static rulesets &amp; default filter subscriptions</strong></summary>

### Built-in Static Rulesets (`rules/`)

| Ruleset ID | Rules | Purpose |
| :--- | :---: | :--- |
| `core_ads` | 28 | Core ad/tracker blocking & local noop surrogate redirects |
| `id_judol` | 61 | Indonesian online gambling (*judol*/slot) & popunder networks |
| `youtube` | 7 | YouTube ad & tracking endpoints |
| `spotify` | 8 | Spotify Web ad-logic & telemetry endpoints |
| `privacy_params` | 1 | Strips tracking query params (`utm_*`, `fbclid`, `gclid`, `si`, `igshid`) |

### Dynamic Filter Subscriptions (`src/shared/storage.ts`)

| Subscription | Default | Focus |
| :--- | :---: | :--- |
| **Peter Lowe's Ad & Tracking List** | Enabled | Lightweight ad & tracker host blocking |
| **ABPindo** | Enabled | Indonesian ads & *judol* websites |
| **uBlock Origin Quick Fixes** | Enabled | Fast breakage & anti-adblock patches |
| **uBlock Origin Filters** | Enabled | General ads & anti-adblock rules |
| **uBlock Origin Badware Risks** | Enabled | Malvertising & fake browser warnings |
| **uBlock Origin Privacy** | Enabled | Trackers & analytics |
| **uBlock Origin Annoyances** | Enabled | Popups & overlays |
| **EasyList** | Optional | Comprehensive global ad filters |
| **EasyPrivacy** | Optional | Comprehensive global tracker filters |
| **HaGeZi Multi PRO** | Optional | Extended DNS/Adblock protection |

</details>

---

## Installation

### Option 1: Install from GitHub Release (Recommended)

No Node.js or build tools required:

1. Download **`nyxblock-v1.0.8.zip`** from the [GitHub Releases](https://github.com/triprnmaji/nyxblock/releases/latest) page.
2. **Extract** the `.zip` archive into a permanent folder (make sure `manifest.json` is directly inside that folder).
3. Open `chrome://extensions/` in Chrome (or any Chromium-based browser).
4. Enable **Developer mode** (toggle in the top-right corner).
5. Click **Load unpacked** and select the extracted folder.
6. *(Optional)* Click the puzzle icon in the toolbar and **Pin NyxBlock**.

### Option 2: Build from Source

**Prerequisites:** Node.js `v22+` and Google Chrome / Chromium (Manifest V3).

1. **Clone and install dependencies:**
   ```bash
   git clone -b AdBlock https://github.com/triprnmaji/nyxblock.git
   cd nyxblock
   npm install
   ```

2. **Build the extension:**
   ```bash
   npm run build
   ```
   This compiles TypeScript bundles via `esbuild`, generates anti-aliased shield PNG icons into `dist/icons/`, and copies static manifests, rules, fonts, and surrogates into `dist/`.

3. **Load in Chrome:**
   - Open `chrome://extensions/` and enable **Developer mode**
   - Click **Load unpacked** and select the `dist/` directory

---

## Development

| Command | Description |
| :--- | :--- |
| `npm run typecheck` | Run TypeScript strict type verification (`tsc --noEmit`) |
| `npm test` | Bundle and execute unit tests (`tests/filter-parser.test.ts`) |
| `npm run build` | Production build to `dist/` |
| `npm run watch` | Watch mode with automatic rebuilds on file changes |
| `npm run pack` | Package clean portable `.zip` into `release/` |

---

## Project Structure

```text
nyxblock/
├── public/
│   ├── manifest.json          # Chrome MV3 manifest & dual-world content scripts
│   ├── fonts/                 # Bundled UI typography (Barlow & Fragment Mono)
│   └── resources/             # Local noop surrogates (js, css, json, vast.xml)
├── rules/                     # Static DNR JSON rulesets (core-ads, id-judol, youtube, spotify, privacy-params)
├── src/
│   ├── background/            # MV3 service worker, alarms, badge counters & Live Logger buffer
│   ├── content/               # MAIN-world shield, ISOLATED cosmetic engine & Shadow DOM element picker
│   ├── core/                  # Adblock/uBO filter parser, RE2 validator, DNR sync & list updater
│   ├── shared/                # Storage helpers, default subscriptions & TypeScript contracts
│   └── ui/                    # Popup, Control Deck (options), Live Logger side panel & UI FX
├── tests/                     # Unit tests for filter parser & compiler quotas
├── build.mjs                  # esbuild bundler & procedural 4x4 MSAA icon generator
└── pack.mjs                   # Portable .zip release packager
```

---

## Privacy & Security

> [!NOTE]
> NyxBlock runs **100% locally** on your device. It collects zero browsing history, zero analytics, and zero personal data.

- **Strict RE2 Safety:** Dynamic regex rules are validated by `isSafeDnrRegex()` (ASCII-only, `<= 140` chars, no lookarounds or backreferences) to stay within Chrome DNR's linear-time memory bounds.
- **No Remote Code:** Downloaded filter subscriptions are parsed strictly into declarative DNR JSON rules and CSS selectors—never evaluated as JavaScript.

---

## License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.

---

<div align="center">
  <sub>Built by <a href="https://github.com/triprnmaji">@triprnmaji</a></sub>
</div>
