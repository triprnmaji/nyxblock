<div align="center">

<img src="assets/logo.svg" width="88" height="88" alt="NyxBlock Logo" />

# NYXBLOCK

**Fast, lightweight ad & popunder blocker for clean, distraction-free browsing.**

[![Release](https://img.shields.io/github/v/release/triprnmaji/nyxblock?style=for-the-badge&label=Release&color=F0544F)](https://github.com/triprnmaji/nyxblock/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/triprnmaji/nyxblock/total?style=for-the-badge&logo=github&label=Downloads&color=0EA5E9)](https://github.com/triprnmaji/nyxblock/releases)
[![Browser](https://img.shields.io/badge/Chrome_%26_Chromium-Compatible-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](#installation)
[![Privacy](https://img.shields.io/badge/Telemetry-Zero_Data-10B981?style=for-the-badge)](#privacy)
[![License](https://img.shields.io/badge/License-MIT-F3F1EB?style=for-the-badge)](LICENSE)

<br />

[Features](#features) &nbsp;•&nbsp;
[Modes & Shortcuts](#modes--shortcuts) &nbsp;•&nbsp;
[Filter Lists](#filter-lists) &nbsp;•&nbsp;
[Installation](#installation) &nbsp;•&nbsp;
[Privacy](#privacy) &nbsp;•&nbsp;
[License](#license)

</div>

---

## Why NyxBlock?

**NyxBlock** is built for people who want a fast, no-nonsense adblocker that handles everyday web clutter—from YouTube and Spotify Web ads to aggressive popunders and gambling banners—without slowing down your browser or breaking normal links.

Everything runs **100% locally** on your device with zero tracking, zero analytics, and zero account requirements.

---

## Features

<table>
  <tr>
    <td width="50%" valign="top">
      <h3><img src="assets/icons/media.svg" width="20" height="20" align="absmiddle" alt="" />&nbsp; YouTube &amp; Spotify Web</h3>
      <ul>
        <li>Removes video, banner, and feed ads on YouTube with automatic skip fallback.</li>
        <li>Silences and skips audio ads on Spotify Web and restores your volume automatically.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3><img src="assets/icons/shield.svg" width="20" height="20" align="absmiddle" alt="" />&nbsp; Anti-Popunder &amp; Anti-Judol</h3>
      <ul>
        <li>Blocks popunder tabs, invisible clickjacking overlays, fake download boxes, and gambling banners.</li>
        <li>Preserves legitimate redirects, shortlinks, and human verification pages.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3><img src="assets/icons/picker.svg" width="20" height="20" align="absmiddle" alt="" />&nbsp; Element Picker &amp; Zapper</h3>
      <ul>
        <li><strong>Pick Mode:</strong> Click any annoying element on a page, preview matches, and block it permanently.</li>
        <li><strong>Zap Mode:</strong> Instantly remove clutter for your current session in one click.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3><img src="assets/icons/logger.svg" width="20" height="20" align="absmiddle" alt="" />&nbsp; Control &amp; Live Logger</h3>
      <ul>
        <li>Per-site modes (<strong>Strict</strong>, <strong>Balanced</strong>, <strong>Off</strong>), one-click <strong>Pause 10m</strong>, and site override manager.</li>
        <li>Real-time Side Panel <strong>Live Logger</strong> to inspect blocked requests and allow/block domains in 1 click.</li>
      </ul>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <h3><img src="assets/icons/cleaner.svg" width="20" height="20" align="absmiddle" alt="" />&nbsp; Cleaner Web Experience</h3>
      <ul>
        <li>Automatically hides common cookie consent popups and floating Google One Tap prompts.</li>
        <li>Supports custom Adblock/uBO rules and cosmetic styling rules.</li>
      </ul>
    </td>
    <td width="50%" valign="top">
      <h3><img src="assets/icons/link.svg" width="20" height="20" align="absmiddle" alt="" />&nbsp; Clean Link Sharing</h3>
      <ul>
        <li>Strips tracking parameters (<code>utm_*</code>, <code>fbclid</code>, <code>gclid</code>, <code>si</code>, <code>igshid</code>, <code>ttclid</code>, etc.) from URLs automatically.</li>
        <li>Import &amp; export your entire configuration as JSON anytime.</li>
      </ul>
    </td>
  </tr>
</table>

---

## Modes & Shortcuts

| Protection Mode | Best For |
| :--- | :--- |
| **Strict** *(Default)* | Maximum protection against ads, popunders, overlays, and gambling banners |
| **Balanced** | Lighter filtering for sites with complex scripts or custom layouts |
| **Off** | Disables filtering completely on a trusted site |

| Shortcut | Action |
| :--- | :--- |
| `Alt + Shift + P` | Launch **Element Picker** on the active tab |
| `Alt + Shift + Z` | Launch **Element Zapper** on the active tab |

---

## Filter Lists

NyxBlock includes **10 curated filter subscriptions** with automatic 12-hour updates, plus support for adding your own filter list URLs and custom rules in Settings.

<details>
<summary><strong>View included filter lists</strong></summary>

| Filter List | Default | Focus |
| :--- | :---: | :--- |
| **Peter Lowe's Ad &amp; Tracking List** | Enabled | Lightweight ad &amp; tracker blocking |
| **ABPindo** | Enabled | Indonesian ads &amp; gambling sites |
| **uBlock Origin Quick Fixes** | Enabled | Fast site breakage &amp; anti-adblock fixes |
| **uBlock Origin Filters** | Enabled | General ads &amp; anti-adblock protection |
| **uBlock Origin Badware Risks** | Enabled | Malvertising &amp; fake browser warnings |
| **uBlock Origin Privacy** | Enabled | Trackers &amp; analytics |
| **uBlock Origin Annoyances** | Enabled | Popups &amp; overlays |
| **EasyList** | Optional | Comprehensive global ad filters |
| **EasyPrivacy** | Optional | Comprehensive global tracker filters |
| **HaGeZi Multi PRO** | Optional | Extended ad &amp; tracker protection |

</details>

---

## Installation

1. Download **`nyxblock-v1.0.0.zip`** from the [GitHub Releases](https://github.com/triprnmaji/nyxblock/releases/latest) page.
2. **Extract** the `.zip` file into a permanent folder (make sure `manifest.json` is directly inside that folder).
3. Open `chrome://extensions/` in Google Chrome (or any Chromium-based browser).
4. Enable **Developer mode** in the top-right corner.
5. Click **Load unpacked** and select the extracted folder.
6. *(Optional)* Click the puzzle icon in the browser toolbar and **Pin NyxBlock**.

---

## Privacy

> [!NOTE]
> NyxBlock runs **100% locally** in your browser. It collects zero browsing history, zero analytics, and zero personal data.

---

## License

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for details.

---

<div align="center">
  <sub>Built by <a href="https://github.com/triprnmaji">@triprnmaji</a></sub>
</div>
