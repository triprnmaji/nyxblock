import { cosmeticRuleMatchesHost } from '../core/filter-parser';
import { getCompiledCosmeticRules } from '../core/dnr-manager';
import { getConfig, normalizeHost, resolveSiteMode } from '../shared/storage';
import { CompiledCosmeticRule, NyxConfig } from '../shared/types';
import { launchElementPicker } from './element-picker';
import { isChallengeContext } from './popunder-heuristics';

/**
 * NyxBlock ISOLATED-world Cosmetic & Procedural Filter Engine
 */
const BUILTIN_GLOBAL_SELECTORS = [
  'ins.adsbygoogle',
  '[id^="google_ads_iframe"]',
  '[id^="div-gpt-ad"]',
  '.mgbox',
  '[id^="mgid"]',
  '.taboola-widget',
  '.OUTBRAIN',
  '#credential_picker_container',
  '#credential_picker_iframe',
  '#onetrust-banner-sdk',
  '#CybotCookiebotDialog',
  '#qc-cmp2-container',
  '.fc-consent-root',
  '.osano-cm-window',
];

const BUILTIN_YOUTUBE_SELECTORS = [
  'ytd-ad-slot-renderer',
  'ytd-in-feed-ad-layout-renderer',
  'ytd-banner-promo-renderer',
  'ytd-statement-banner-renderer',
  'ytd-promoted-sparkles-web-renderer',
  'ytd-promoted-video-renderer',
  'ytd-compact-promoted-video-renderer',
  'ytd-display-ad-renderer',
  'ytd-companion-slot-renderer',
  'ytd-rich-item-renderer:has(ytd-ad-slot-renderer)',
  'ytd-rich-item-renderer:has(ad-badge-view-model)',
  'ytd-rich-item-renderer:has(feed-ad-metadata-view-model)',
  'ytd-rich-item-renderer:has(ad-avatar-lockup-view-model)',
  'ytd-rich-item-renderer:has(.yt-badge-shape--ad)',
  'ytd-rich-item-renderer:has(a[href*="googleadservices.com"])',
  'ytd-rich-item-renderer:has(a[href*="doubleclick.net"])',
  'ytd-rich-item-renderer:has(a[href*="/aclk?"])',
  'ytd-rich-section-renderer:has(ytd-ad-slot-renderer)',
  'ytd-rich-section-renderer:has(ad-badge-view-model)',
  'yt-lockup-view-model:has(ad-badge-view-model)',
  'yt-lockup-view-model:has(feed-ad-metadata-view-model)',
  'yt-lockup-view-model:has(a[href*="googleadservices.com"])',
  'yt-lockup-view-model:has(a[href*="/aclk?"])',
  'ytd-reel-video-renderer:has(ytd-ad-slot-renderer)',
  'ytd-reel-video-renderer:has(ad-badge-view-model)',
  '#masthead-ad',
  '.ytd-merch-shelf-renderer',
  'ytd-enforcement-message-view-model',
  'yt-mealbar-promo-renderer',
  '#toast:has(> #text-container > yt-formatted-string#text.yt-notification-action-renderer)',
];

const BUILTIN_SPOTIFY_SELECTORS = [
  '[data-testid="upgrade-button"]',
  '[data-testid="hpto-parent"]',
  '[data-testid="leaderboard-ad"]',
  '[data-testid="sponsored-badge"]',
];

const BUILTIN_JUDOL_SELECTORS = [
  '.bannertop',
  '.banner-ads',
  '.banner-iklan',
  '.box-ads',
  '.iklan-atas',
  '.iklan-bawah',
  '.iklan-tengah',
  '.iklan-float',
  '.float-ads',
  '.floating-ads',
  '.sticky-ads',
  '.row-ads',
  '.kln',
  '.ikln',
  'a[href*="slot" i]:has(> img)',
  'a[href*="gacor" i]:has(> img)',
  'a[href*="maxwin" i]:has(> img)',
  'a[href*="togel" i]:has(> img)',
  'a[href*="sbobet" i]:has(> img)',
  'a[href*="judol" i]:has(> img)',
  'a[href*="pragmatic" i]:has(> img)',
  'a[href*="cutt.ly/" i]:has(> img[src$=".gif" i])',
  'a[href*="s.id/" i]:has(> img[src$=".gif" i])',
  'a[href*="bit.ly/" i]:has(> img[src$=".gif" i])',
  'img[src*="Gif-ADs-" i]',
];

const JUDOL_TEXT_RE =
  /(slot\s*gacor|maxwin|rtp\s*live|rtp\s*slot|deposit\s*(pulsa|pertama)|bonus\s*new\s*member|member\s*baru|pasti\s*(menang|jackpot|wd|maxwin)|bandar\s*togel|judi\s*online|daftar\s*(vip|situs)|situs\s*slot|sbobet|pragmatic\s*play|mahjong\s*ways|depo\s*murah|wede|microgaming|coba\s*demo)/i;
const JUDOL_HREF_RE =
  /(slot|gacor|maxwin|togel|sbobet|judol|judi|casino|pragmatic|rtpslot|depo|wede|withdraw|jackpot|microgaming|pgsoft|habanero|spadegaming|joker123|mahjong|olympus|zeus|aviax|adfractal|adexchangeclear|tasterdinger|effectivegatecpm|topcreativeformat|highcpmgate|profitablecpmrate|profitablegatecpm|highperformanceformat|adsterra|monetag|popads|popcash|galaksion|hilltopads|clickadu|exoclick|tsyndicate|dewa\d+|hoki\d+|suroso\d+|bandar\d+|royal\d+|tokyo\d+|macau|\d{2,3}\.(com|net|org|vip|bet|casino|win|top|xyz|club|site|online))/i;
const SHORTLINK_RE =
  /^https?:\/\/(bit\.ly|s\.id|cutt\.ly|rebrand\.ly|t\.ly|tinyurl\.com|lynk\.id|linktr\.ee|gg\.gg|shorturl\.at)\//i;
const SAFE_EXTERNAL_HOSTS = [
  'youtube.com',
  'youtu.be',
  'play.google.com',
  'apps.apple.com',
  'github.com',
  'discord.com',
  'discord.gg',
  'twitter.com',
  'x.com',
  'instagram.com',
  'facebook.com',
  'tiktok.com',
  't.me',
  'telegram.me',
  'saweria.co',
  'trakteer.id',
  'ko-fi.com',
  'patreon.com',
  'paypal.com',
];

function isSafeExternalUrl(href: string): boolean {
  try {
    const h = new URL(href).hostname.toLowerCase();
    return SAFE_EXTERNAL_HOSTS.some((safe) => h === safe || h.endsWith('.' + safe));
  } catch {
    return false;
  }
}

const SAFE_IFRAME_RE =
  /(youtube\.com|youtube-nocookie\.com|youtu\.be|vimeo\.com|dailymotion\.com|drive\.google\.com|ok\.ru|vk\.com|disqus\.com|recaptcha|hcaptcha|challenges\.cloudflare\.com|turnstile|streamtape|dood|filemoon|vidhide|mp4upload|blogger\.com)/i;

const INTERSTITIAL_CTA_RE =
  /\b(shop now|learn more|install now|install|play now|download now|claim now|open app|visit site|beli sekarang|daftar sekarang|main sekarang)\b/i;
const FAKE_SCAM_WIDGET_RE =
  /(browser recommended|install opera|opera one|your browser is out of date|update your browser|free vpn|to continue watching|adblock(er)?\s*(detected|is enabled|found)|disable\s+(your\s+)?adblock(er)?|how\s+to\s+disable\s+(your\s+)?adblock(er)?|check the box|if you are not a robot|i'?m not a robot|click allow to continue|press allow|congratulations!|bonus has been approved|get bonus|claim your (bonus|reward|prize)|you have won|spin and win|lucky winner|tap to claim|preparing your download link|generating your download link|your download link is ready|please wait a few seconds[\s\S]{0,80}download|download[\s\S]{0,80}please wait a few seconds|fast mirror download|fast download[\s\S]{0,120}(high[- ]speed|no waiting|hd quality|download now|sponsored)|high[- ]speed (download|server)|no waiting\s*[·•|-]|download speed[\s\S]{0,40}same file|use fast server|download as[\s\S]{0,40}(zip|rar|7z|tar)|opens on phone and pc|download (zip|rar|apk)|free\s*[·•|-]\s*fast\s*[·•|-]\s*direct|direct\s*[·•|-]\s*no sign-?up)/i;
const ANTI_ADBLOCK_MODAL_RE =
  /(adblock(er)?\s*(detected|is\s+enabled|found)|disable\s+(your\s+)?adblock(er)?|how\s+to\s+disable\s+(your\s+)?adblock(er)?|turn\s+off\s+(your\s+)?adblock(er)?|whitelist\s+(this\s+site|us|our\s+site)|we\s+rely\s+on\s+ads\s+to\s+keep|please\s+support\s+us\s+by\s+disabling\s+(your\s+)?adblock|i'?ve\s+disabled\s+it[\s\S]{0,180}reload(\s+page)?)/i;
const AD_CORNER_LABEL_RE = /^(ad|ads|iklan|sponsored)$/i;
const AD_HEADLINE_LEAF_RE =
  /^(fast download|fast mirror download|download speed|preparing your download link\.{0,3}|use fast server|download zip|adblock(er)?\s*detected|how\s+to\s+disable\s+(your\s+)?adblock(er)?)$/i;

function hasCornerAdLabel(container: HTMLElement): boolean {
  const leaves = container.querySelectorAll<HTMLElement>('span, div, a, small, label, p');
  for (const leaf of leaves) {
    if (leaf.children.length > 0) continue;
    const t = leaf.textContent?.trim() ?? '';
    if (!t || t.length > 12 || !AD_CORNER_LABEL_RE.test(t)) continue;
    const r = leaf.getBoundingClientRect();
    if (r.width > 0 && r.width <= 90 && r.height > 0 && r.height <= 32) {
      return true;
    }
  }
  return false;
}
const REAL_CAPTCHA_IFRAME_SEL =
  'iframe[src*="google.com/recaptcha"], iframe[src*="recaptcha.net"], iframe[src*="hcaptcha.com"], iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], iframe[id*="cf-chl" i], iframe[title*="Cloudflare" i], .cf-turnstile iframe';

function isChallengePage(): boolean {
  if (isChallengeContext(location.hostname.toLowerCase(), location.pathname, location.search)) return true;
  if (
    document.getElementById('challenge-form') ||
    document.querySelector('script[src*="/cdn-cgi/challenge-platform"]')
  ) {
    return true;
  }
  return false;
}

function findBackdropAncestor(el: HTMLElement): HTMLElement {
  let current: HTMLElement = el;
  let parent = current.parentElement;
  for (let i = 0; i < 4 && parent && parent !== document.body && parent !== document.documentElement; i++) {
    const style = window.getComputedStyle(parent);
    const rect = parent.getBoundingClientRect();
    if (
      style.position === 'fixed' &&
      rect.width >= window.innerWidth * 0.8 &&
      rect.height >= window.innerHeight * 0.8
    ) {
      current = parent;
      parent = current.parentElement;
      continue;
    }
    if (parent.children.length === 1 && rect.height <= 640) {
      current = parent;
      parent = current.parentElement;
      continue;
    }
    break;
  }
  return current;
}

function unlockScrollAndClearBlur(): void {
  for (const rootEl of [document.body, document.documentElement]) {
    if (!rootEl) continue;
    const cs = window.getComputedStyle(rootEl);
    if (rootEl.style.overflow === 'hidden' || cs.overflow === 'hidden' || cs.overflowY === 'hidden') {
      rootEl.dataset.nyxBodyUnlocked = '1';
      rootEl.style.setProperty('overflow', 'auto', 'important');
      rootEl.style.setProperty('overflow-y', 'auto', 'important');
    }
    if (cs.pointerEvents === 'none') {
      rootEl.dataset.nyxBodyUnlocked = '1';
      rootEl.style.setProperty('pointer-events', 'auto', 'important');
    }
    if (cs.filter && cs.filter.includes('blur')) {
      rootEl.dataset.nyxBodyUnlocked = '1';
      rootEl.style.setProperty('filter', 'none', 'important');
    }
  }
  const contentNodes = document.querySelectorAll<HTMLElement>(
    'body > *, main, article, #app, #root, #page, #wrapper, .site, .site-content, .content',
  );
  for (const child of contentNodes) {
    if (child.id === '__nyx_picker_host' || child.id === 'nyx-cosmetic-style' || child.dataset.nyxAdbHidden) continue;
    const cs = window.getComputedStyle(child);
    if (cs.filter && cs.filter.includes('blur')) {
      child.dataset.nyxBodyUnlocked = '1';
      child.style.setProperty('filter', 'none', 'important');
    }
    if (cs.pointerEvents === 'none') {
      child.dataset.nyxBodyUnlocked = '1';
      child.style.setProperty('pointer-events', 'auto', 'important');
    }
    if (child.parentElement === document.body) {
      const r = child.getBoundingClientRect();
      const hasDimBg =
        (cs.backgroundColor && cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
        (cs.backdropFilter && cs.backdropFilter.includes('blur'));
      if (
        hasDimBg &&
        cs.position === 'fixed' &&
        r.width >= window.innerWidth * 0.85 &&
        r.height >= window.innerHeight * 0.85 &&
        (child.textContent?.trim().length ?? 0) === 0
      ) {
        hideModalNonDestructively(child);
      }
    }
  }
}

function hideModalNonDestructively(target: HTMLElement): boolean {
  if (target === document.body || target === document.documentElement) return false;
  if (
    target.querySelector('article, main, nav, [role="main"], #main, #content, .post, .entry-content, .sidebar, #sidebar') ||
    target.querySelectorAll('p').length > 3 ||
    target.querySelectorAll('a').length > 4
  ) {
    return false;
  }
  if (target.tagName === 'DIALOG' && typeof (target as HTMLDialogElement).close === 'function') {
    try {
      (target as HTMLDialogElement).close();
    } catch {
      // ignore
    }
  }
  // Keep modal element attached in DOM off-screen (non-display:none) so anti-tamper watchdogs never detect removal and blank body
  const alreadyHidden =
    target.dataset.nyxAdbHidden === '1' && target.style.getPropertyValue('left') === '-99999px';
  if (!target.dataset.nyxAdbHidden) {
    target.dataset.nyxPrevAria = target.getAttribute('aria-hidden') ?? '__none__';
  }
  target.dataset.nyxAdbHidden = '1';
  target.setAttribute('aria-hidden', 'true');
  target.style.setProperty('visibility', 'hidden', 'important');
  target.style.setProperty('opacity', '0', 'important');
  target.style.setProperty('pointer-events', 'none', 'important');
  target.style.setProperty('position', 'fixed', 'important');
  target.style.setProperty('left', '-99999px', 'important');
  target.style.setProperty('top', '-99999px', 'important');
  target.style.setProperty('width', '1px', 'important');
  target.style.setProperty('height', '1px', 'important');
  target.style.setProperty('overflow', 'hidden', 'important');
  target.style.setProperty('z-index', '-2147483647', 'important');
  return !alreadyHidden;
}

function restoreHiddenElements(restoreProcedural: boolean, restoreAdb: boolean): void {
  if (restoreProcedural) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-nyx-proc-hidden="1"]')) {
      el.style.removeProperty('display');
      delete el.dataset.nyxProcHidden;
    }
  }
  if (restoreAdb) {
    for (const el of document.querySelectorAll<HTMLElement>('[data-nyx-adb-hidden="1"]')) {
      for (const prop of [
        'visibility',
        'opacity',
        'pointer-events',
        'position',
        'left',
        'top',
        'width',
        'height',
        'overflow',
        'z-index',
      ]) {
        el.style.removeProperty(prop);
      }
      if ('nyxPrevAria' in el.dataset) {
        const prev = el.dataset.nyxPrevAria;
        if (!prev || prev === '__none__') el.removeAttribute('aria-hidden');
        else el.setAttribute('aria-hidden', prev);
        delete el.dataset.nyxPrevAria;
      }
      delete el.dataset.nyxAdbHidden;
    }
    for (const el of document.querySelectorAll<HTMLElement>('[data-nyx-body-unlocked="1"]')) {
      el.style.removeProperty('overflow');
      el.style.removeProperty('overflow-y');
      el.style.removeProperty('pointer-events');
      el.style.removeProperty('filter');
      delete el.dataset.nyxBodyUnlocked;
    }
  }
}

function getEffectiveHostname(): string {
  if (location.hostname) return location.hostname.toLowerCase();
  try {
    const origins = location.ancestorOrigins;
    if (origins && origins.length > 0) {
      for (let i = origins.length - 1; i >= 0; i--) {
        const origin = origins[i];
        if (origin && origin.startsWith('http')) {
          const h = new URL(origin).hostname.toLowerCase();
          if (h) return h;
        }
      }
    }
  } catch {
    // ignore
  }
  try {
    if (document.referrer) {
      const h = new URL(document.referrer).hostname.toLowerCase();
      if (h) return h;
    }
  } catch {
    // ignore
  }
  return '';
}

function removeOverlayAndUnlockScroll(el: HTMLElement, forceUnlock = false): boolean {
  const target = findBackdropAncestor(el);
  if (target === document.body || target === document.documentElement) return false;
  const style = window.getComputedStyle(target);
  const rect = target.getBoundingClientRect();
  const wasFullscreen =
    forceUnlock ||
    target.tagName === 'DIALOG' ||
    (style.position === 'fixed' && rect.width >= window.innerWidth * 0.8 && rect.height >= window.innerHeight * 0.8);

  let changed = true;
  if (forceUnlock) {
    changed = hideModalNonDestructively(target);
  } else {
    target.remove();
  }
  if (wasFullscreen) {
    unlockScrollAndClearBlur();
  }
  return changed;
}

function isAdSizedIframe(iframe: HTMLIFrameElement): boolean {
  const rect = iframe.getBoundingClientRect();
  const w = rect.width || Number(iframe.getAttribute('width')) || 0;
  const h = rect.height || Number(iframe.getAttribute('height')) || 0;
  if (w < 120 || h < 40) return false;
  // Also catch vignette/interstitial iframes (either fixed themselves or inside fixed overlay)
  const selfStyle = window.getComputedStyle(iframe);
  if (selfStyle.position === 'fixed' && (Number(selfStyle.zIndex) >= 9999 || Number(selfStyle.opacity) <= 0.05)) {
    return true;
  }
  const parentStyle = iframe.parentElement ? window.getComputedStyle(iframe.parentElement) : null;
  if (parentStyle && parentStyle.position === 'fixed' && Number(parentStyle.zIndex) >= 9999) {
    return true;
  }
  // Standard IAB ad boxes & strips (300x250, 336x280, 728x90, 468x60, 160x600, 320x100)
  const isBoxAd = w <= 420 && h <= 360;
  const isBannerStrip = w >= 300 && h <= 140;
  const isSkyscraper = w <= 220 && h >= 400;
  return isBoxAd || isBannerStrip || isSkyscraper;
}

let styleElement: HTMLStyleElement | null = null;
let activeConfig: NyxConfig | null = null;
let activeProceduralRules: CompiledCosmeticRule[] = [];
let scanScheduled = false;
let domObserver: MutationObserver | null = null;

function isExtensionContextValid(): boolean {
  try {
    return Boolean(chrome?.runtime?.id);
  } catch {
    return false;
  }
}

function safeSendMessage(payload: unknown): void {
  if (!isExtensionContextValid()) return;
  try {
    chrome.runtime.sendMessage(payload).catch(() => {});
  } catch {
    // Extension was reloaded while this tab stayed open; ignore cleanly
  }
}

function syncMainShield(config: NyxConfig, siteMode: string): void {
  const active = config.enabled && siteMode !== 'off';
  const strict = siteMode === 'strict';
  window.dispatchEvent(
    new CustomEvent('nyx:config', {
      detail: {
        enabled: active,
        strict,
        youtube: active && config.shields.youtube,
        spotify: active && config.shields.spotify,
        judol: active && config.shields.judol,
        popunder: active && config.shields.popunder,
      },
    }),
  );
}

function isValidCssSelector(selector: string): boolean {
  try {
    return typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
      ? CSS.supports(`selector(${selector})`)
      : true;
  } catch {
    return false;
  }
}

function injectStaticCss(
  selectors: string[],
  styleRules: Array<{ selector: string; style: string }> = [],
): void {
  const chunks: string[] = [];
  for (let i = 0; i < selectors.length; i += 50) {
    const slice = selectors.slice(i, i + 50);
    if (isValidCssSelector(slice.join(','))) {
      chunks.push(`${slice.join(',\n')} { display: none !important; }`);
    } else {
      const valid = slice.filter(isValidCssSelector);
      if (valid.length > 0) {
        chunks.push(`${valid.join(',\n')} { display: none !important; }`);
      }
    }
  }
  for (const rule of styleRules) {
    if (isValidCssSelector(rule.selector)) {
      chunks.push(`${rule.selector} { ${rule.style} }`);
    }
  }
  const css = chunks.join('\n');
  if (!styleElement) {
    styleElement = document.createElement('style');
    styleElement.id = 'nyx-cosmetic-style';
    styleElement.type = 'text/css';
    (document.head || document.documentElement).appendChild(styleElement);
  }
  if (styleElement.textContent !== css) {
    styleElement.textContent = css;
  }
}

function runProceduralAndJudolScan(hostname: string, siteMode: string): void {
  if (!activeConfig || !activeConfig.enabled || siteMode === 'off' || !activeConfig.shields.cosmetic) {
    return;
  }
  if (isChallengePage()) {
    return;
  }

  let removedCount = 0;

  // 1. User/subscription procedural rules (:has-text, :upward, :remove)
  for (const rule of activeProceduralRules) {
    if (!rule.procedural) continue;
    let nodes: NodeListOf<Element>;
    try {
      nodes = document.querySelectorAll(rule.procedural.baseSelector);
    } catch {
      continue;
    }

    let textRe: RegExp | null = null;
    if (rule.procedural.hasText) {
      try {
        textRe = new RegExp(rule.procedural.hasText.pattern, rule.procedural.hasText.flags);
      } catch {
        continue;
      }
    }

    for (const node of nodes) {
      if (textRe && !textRe.test(node.textContent ?? '')) {
        continue;
      }
      let target: HTMLElement | null = node as HTMLElement;
      if (rule.procedural.upward) {
        for (let i = 0; i < rule.procedural.upward && target; i++) {
          target = target.parentElement;
        }
      }
      if (!target || target === document.body || target === document.documentElement) continue;
      if (rule.procedural.removeNode) {
        target.remove();
      } else {
        target.dataset.nyxProcHidden = '1';
        target.style.setProperty('display', 'none', 'important');
      }
      removedCount++;
    }
  }

  // 2. Indonesian Judol heuristic DOM cleaner (strict/balanced on general websites)
  const isSpecialApp =
    hostname === 'youtube.com' ||
    hostname.endsWith('.youtube.com') ||
    hostname === 'open.spotify.com' ||
    hostname === 'github.com' ||
    hostname === 'google.com';

  if (activeConfig.shields.judol && siteMode === 'strict' && !isSpecialApp) {
    const candidates = document.querySelectorAll<HTMLElement>(
      'a[href], iframe, marquee, div[style*="fixed"], aside[style*="fixed"]',
    );
    for (const el of candidates) {
      if (el.dataset.nyxChecked) continue;
      el.dataset.nyxChecked = '1';

      if (el.tagName === 'MARQUEE' && JUDOL_TEXT_RE.test(el.textContent ?? '')) {
        el.remove();
        removedCount++;
        continue;
      }

      if (el.tagName === 'A') {
        const anchor = el as HTMLAnchorElement;
        const href = anchor.href || '';
        const rawHref = anchor.getAttribute('href') || '';
        const isExternal =
          (href.startsWith('http') && !href.includes(hostname) && !isSafeExternalUrl(href)) ||
          /^\/(go|out|klik|ads|redirect|link)\//i.test(rawHref);
        const img = anchor.querySelector('img');

        if (isExternal && img) {
          const imgSrc =
            img.currentSrc ||
            img.getAttribute('src') ||
            img.getAttribute('data-src') ||
            img.getAttribute('data-lazy-src') ||
            '';
          const metaBlob = `${href} ${imgSrc} ${img.alt || ''} ${img.title || ''} ${anchor.title || ''}`;
          const isAnimatedExternalGif = /\.gif(\?|#|$)/i.test(imgSrc);
          const isExplicitJudol =
            JUDOL_HREF_RE.test(metaBlob) ||
            SHORTLINK_RE.test(href) ||
            JUDOL_TEXT_RE.test(anchor.textContent ?? '');

          if (isExplicitJudol || isAnimatedExternalGif) {
            const stickyParent = anchor.closest('[style*="fixed"], [style*="sticky"], .ads, .banner') as HTMLElement | null;
            if (stickyParent && stickyParent !== document.body) {
              stickyParent.remove();
            } else {
              anchor.remove();
            }
            removedCount++;
            continue;
          }
        } else if (isExternal && JUDOL_HREF_RE.test(href)) {
          // Remove ad-network anchor and collapse empty ad wrapper div (such as 728x90 / 300x250 containers with inline <script>)
          const wrap = anchor.parentElement;
          anchor.remove();
          if (wrap && wrap !== document.body && wrap !== document.documentElement) {
            const nonScriptChildren = Array.from(wrap.children).filter((ch) => ch.tagName !== 'SCRIPT' && ch.tagName !== 'STYLE');
            if (nonScriptChildren.length === 0) {
              wrap.remove();
            }
          }
          removedCount++;
          continue;
        }
      }

      if (el.tagName === 'IFRAME') {
        const iframe = el as HTMLIFrameElement;
        if (iframe.matches(REAL_CAPTCHA_IFRAME_SEL) || iframe.closest('.cf-turnstile, .g-recaptcha, .h-captcha, [id*="cf-chl" i]')) {
          continue;
        }
        const src = iframe.getAttribute('src') || '';
        const isBlankOrSrcdoc =
          !src ||
          src === 'about:blank' ||
          src.startsWith('javascript:') ||
          src.startsWith('blob:') ||
          src.startsWith('data:') ||
          iframe.hasAttribute('srcdoc');
        if (JUDOL_HREF_RE.test(src) && !src.includes(hostname)) {
          iframe.remove();
          removedCount++;
          continue;
        }
        try {
          const innerBody = iframe.contentDocument?.body;
          if (innerBody && !innerBody.querySelector(REAL_CAPTCHA_IFRAME_SEL)) {
            const innerTxt = innerBody.textContent ?? '';
            if (
              (innerTxt.length > 0 && innerTxt.length < 480 && FAKE_SCAM_WIDGET_RE.test(innerTxt)) ||
              hasCornerAdLabel(innerBody)
            ) {
              iframe.remove();
              removedCount++;
              continue;
            }
          }
        } catch {
          // Cross-origin iframe
        }
        const rect = iframe.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0 && !iframe.getAttribute('width')) {
          delete el.dataset.nyxChecked;
          continue;
        }
        if ((isBlankOrSrcdoc || (src.startsWith('http') && !src.includes(hostname) && !SAFE_IFRAME_RE.test(src))) && isAdSizedIframe(iframe)) {
          iframe.remove();
          removedCount++;
          continue;
        }
      }
    }

    // Detect cloaked external image-only ad banners (covers 300x250 boxes, 728x90 strips, & stacked grids)
    const bannerClusters = new Map<HTMLElement, HTMLAnchorElement[]>();
    for (const anchor of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      if (anchor.dataset.nyxBannerChecked) continue;
      if (anchor.closest('header, nav, footer')) {
        anchor.dataset.nyxBannerChecked = '1';
        continue;
      }

      const href = anchor.href || '';
      const rawHref = anchor.getAttribute('href') || '';
      const isExternalOrCloaked =
        (href.startsWith('http') && !href.includes(hostname) && !isSafeExternalUrl(href)) ||
        /^\/(go|out|klik|ads|redirect|link)\//i.test(rawHref);
      if (!isExternalOrCloaked) {
        anchor.dataset.nyxBannerChecked = '1';
        continue;
      }

      const img = anchor.querySelector('img');
      if (!img || (anchor.textContent?.trim().length ?? 0) > 0) {
        anchor.dataset.nyxBannerChecked = '1';
        continue;
      }

      const rect = img.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        if (!img.dataset.nyxLoadHooked) {
          img.dataset.nyxLoadHooked = '1';
          img.addEventListener('load', () => scheduleScan(), { once: true });
        }
        continue;
      }

      const isAdSizedImage = rect.width >= 150 && rect.height >= 40 && rect.height <= 420;
      if (!isAdSizedImage) {
        anchor.dataset.nyxBannerChecked = '1';
        continue;
      }

      const rel = (anchor.getAttribute('rel') || '').toLowerCase();
      const isSponsoredAttr =
        anchor.target === '_blank' && (rel.includes('nofollow') || rel.includes('sponsored') || rel.includes('noopener'));
      const inAdWrapper = Boolean(
        anchor.closest('[class*="ad" i], [id*="ad" i], [class*="banner" i], [class*="iklan" i], [class*="sponsor" i], center'),
      );

      if (inAdWrapper && isSponsoredAttr) {
        anchor.remove();
        removedCount++;
        continue;
      }

      // Walk up up to 4 levels to find shared row/grid container for 2+ side-by-side or stacked banners
      let groupParent: HTMLElement | null = anchor.parentElement;
      for (let step = 0; step < 4 && groupParent && groupParent.children.length === 1; step++) {
        groupParent = groupParent.parentElement;
      }
      if (
        groupParent &&
        groupParent !== document.body &&
        groupParent !== document.documentElement &&
        groupParent.tagName !== 'MAIN'
      ) {
        const list = bannerClusters.get(groupParent) ?? [];
        list.push(anchor);
        bannerClusters.set(groupParent, list);
      }
    }
    for (const [, anchors] of bannerClusters) {
      if (anchors.length >= 2) {
        for (const a of anchors) {
          a.remove();
          removedCount++;
        }
      }
    }

    // Detect Vignette / Social Bar / Interstitial / Inline Fake-Player ad overlays
    const rootOverlays = document.querySelectorAll<HTMLElement>(
      'body > *, html > *, div[style*="fixed"], div[style*="99999"], div[style*="2147483647"], [data-nyx-shadow="1"]',
    );
    for (const overlay of rootOverlays) {
      if (
        overlay.id === '__nyx_picker_host' ||
        overlay.id === 'nyx-cosmetic-style' ||
        overlay === document.head ||
        overlay === document.body ||
        overlay.dataset.nyxOverlayChecked ||
        overlay.dataset.nyxAdbHidden ||
        overlay.querySelector('[data-nyx-adb-hidden="1"]')
      ) {
        continue;
      }
      if (overlay.querySelector(REAL_CAPTCHA_IFRAME_SEL)) {
        overlay.dataset.nyxOverlayChecked = '1';
        continue;
      }
      const style = window.getComputedStyle(overlay);
      const z = Number(style.zIndex) || 0;
      const rect = overlay.getBoundingClientRect();
      const isShadowAd = overlay.dataset.nyxShadow === '1';

      // Confirmed Shadow DOM ad host flagged by main-shield
      if (
        isShadowAd &&
        (style.position === 'fixed' ||
          style.position === 'sticky' ||
          (rect.width >= 200 && rect.height >= 60 && rect.height <= 650))
      ) {
        if (removeOverlayAndUnlockScroll(overlay, true)) {
          removedCount++;
        }
        continue;
      }

      if (style.position !== 'fixed' || z < 99999) continue;

      const txt = overlay.textContent ?? '';

      const hasAdIframe = Array.from(overlay.querySelectorAll('iframe')).some((ifr) => {
        const s = ifr.getAttribute('src') || '';
        return !s || s === 'about:blank' || ifr.hasAttribute('srcdoc') || (s.startsWith('http') && !s.includes(hostname) && !SAFE_IFRAME_RE.test(s));
      });
      const hasCtaText = INTERSTITIAL_CTA_RE.test(txt) || (txt.length < 400 && FAKE_SCAM_WIDGET_RE.test(txt));
      const hasExternalCta =
        hasCtaText &&
        (z >= 1000000 ||
          FAKE_SCAM_WIDGET_RE.test(txt) ||
          Array.from(overlay.querySelectorAll<HTMLAnchorElement>('a[href]')).some(
            (a) => a.href.startsWith('http') && !a.href.includes(hostname) && !isSafeExternalUrl(a.href),
          ));

      if (hasAdIframe || hasExternalCta) {
        removeOverlayAndUnlockScroll(overlay);
        removedCount++;
      }
    }

    // If running inside an ad-sized iframe (300x250 box OR 728x90 leaderboard) with fake download/scam or "Ad"/"Sponsored" corner label, collapse it
    const isAdSizedFrame =
      window !== window.top &&
      ((window.innerWidth <= 480 && window.innerHeight <= 420) ||
        (window.innerWidth <= 980 && window.innerHeight <= 150));
    if (isAdSizedFrame && document.body && !document.body.querySelector(REAL_CAPTCHA_IFRAME_SEL)) {
      const bodyTxt = document.body.textContent ?? '';
      if (
        (bodyTxt.length > 0 && bodyTxt.length < 420 && FAKE_SCAM_WIDGET_RE.test(bodyTxt)) ||
        hasCornerAdLabel(document.body)
      ) {
        document.documentElement.style.setProperty('display', 'none', 'important');
        document.body.innerHTML = '';
        removedCount++;
      }
    }

    // Anti-Adblock modal & fullscreen iframe-modal killer (bottom-up so page wrappers are NEVER touched)
    const SITE_CONTENT_MARKER_SEL = `article, main, nav, [role="main"], #main, #content, .post, .entry-content, .sidebar, #sidebar, ${REAL_CAPTCHA_IFRAME_SEL}`;
    if (document.body) {
      const bodyRaw = document.body.textContent ?? '';
      if (
        window !== window.top &&
        bodyRaw.length > 0 &&
        bodyRaw.length <= 1200 &&
        document.body.children.length <= 5 &&
        document.body.querySelectorAll('p').length <= 3 &&
        document.body.querySelectorAll('a').length <= 4 &&
        !document.body.querySelector(SITE_CONTENT_MARKER_SEL) &&
        ANTI_ADBLOCK_MODAL_RE.test(bodyRaw)
      ) {
        document.documentElement.style.setProperty('display', 'none', 'important');
        document.body.innerHTML = '';
        removedCount++;
      } else if (/adblock|rely on ads|i'?ve disabled it|whitelist/i.test(bodyRaw)) {
        const candidates = Array.from(
          document.querySelectorAll<HTMLElement>(
            'dialog, [role="dialog"], [aria-modal="true"], div, section, aside, form',
          ),
        ).reverse();
        for (const el of candidates) {
          if (!el.isConnected || el === document.body || el === document.documentElement) continue;
          if (el.id === '__nyx_picker_host' || el.id === 'nyx-cosmetic-style') continue;
          if (el.dataset.nyxAdbHidden || el.querySelector('[data-nyx-adb-hidden="1"]')) continue;
          if (el.querySelector(SITE_CONTENT_MARKER_SEL)) continue;
          if (el.querySelectorAll('p').length > 3 || el.querySelectorAll('a').length > 4) continue;

          let txt = '';
          if (el.querySelector('script, style')) {
            const clone = el.cloneNode(true) as HTMLElement;
            for (const s of clone.querySelectorAll('script, style')) s.remove();
            txt = clone.textContent ?? '';
          } else {
            txt = el.textContent ?? '';
          }
          if (txt.length === 0 || txt.length > 1600 || !ANTI_ADBLOCK_MODAL_RE.test(txt)) continue;

          const cs = window.getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden') continue;
          const r = el.getBoundingClientRect();
          const isExplicitDialog =
            cs.position === 'fixed' ||
            el.tagName === 'DIALOG' ||
            el.getAttribute('role') === 'dialog' ||
            el.getAttribute('aria-modal') === 'true';

          if (isExplicitDialog && r.width >= 200 && r.height >= 90) {
            if (removeOverlayAndUnlockScroll(el, true)) {
              removedCount++;
            }
          }
        }
      }
    }

    // Detect inline or nested fake "Browser Recommended / Install Opera / Fake Download / Ad-badge" boxes
    for (const box of document.querySelectorAll<HTMLElement>('a, div, section, aside, dialog')) {
      if (!box.isConnected || box.dataset.nyxScamChecked) continue;
      if (box.children.length > 22 || box === document.body) continue;
      if (box.querySelector(REAL_CAPTCHA_IFRAME_SEL) || box.querySelector('article, main, nav, header, footer')) {
        box.dataset.nyxScamChecked = '1';
        continue;
      }
      // Compute visible text excluding inline <script>/<style> payloads inside the wrapper
      let txt = '';
      if (box.querySelector('script, style')) {
        const clone = box.cloneNode(true) as HTMLElement;
        for (const s of clone.querySelectorAll('script, style')) s.remove();
        txt = clone.textContent ?? '';
      } else {
        txt = box.textContent ?? '';
      }
      if (txt.length === 0 || txt.length >= 460) continue;
      const isScamText = FAKE_SCAM_WIDGET_RE.test(txt);
      const isAdLabelBox =
        !isScamText &&
        hasCornerAdLabel(box) &&
        (INTERSTITIAL_CTA_RE.test(txt) ||
          /\b(download|fast server|use fast|zip|rar|7z|apk)\b/i.test(txt) ||
          Boolean(box.querySelector('a, button')));
      if (isScamText || isAdLabelBox) {
        const rect = box.getBoundingClientRect();
        if (rect.width >= 180 && rect.width <= 1200 && rect.height >= 45 && rect.height <= 650) {
          box.dataset.nyxScamChecked = '1';
          removeOverlayAndUnlockScroll(box);
          removedCount++;
        }
      }
    }

    // Leaf-upward catcher: catches fake download/sponsored/anti-adblock widgets regardless of wrapper nesting or child count
    for (const leaf of document.querySelectorAll<HTMLElement>('span, div, p, b, strong, h1, h2, h3, h4, h5')) {
      if (!leaf.isConnected) continue;
      const leafTxt = leaf.textContent?.trim() ?? '';
      if (!leafTxt || leafTxt.length > 64 || !AD_HEADLINE_LEAF_RE.test(leafTxt)) continue;
      const isAntiAdblockLeaf = /adblock/i.test(leafTxt);
      if (!isAntiAdblockLeaf && leaf.children.length > 0) continue;

      let card: HTMLElement | null = leaf.parentElement;
      let chosen: HTMLElement | null = null;
      for (let i = 0; i < 6 && card && card !== document.body && card !== document.documentElement; i++) {
        if (card.dataset.nyxAdbHidden || card.querySelector('[data-nyx-adb-hidden="1"]')) break;
        if (card.querySelector(SITE_CONTENT_MARKER_SEL)) break;
        if (!isAntiAdblockLeaf && card.querySelector('h1, header, footer')) break;
        const r = card.getBoundingClientRect();
        const t = card.textContent ?? '';
        if (
          isAntiAdblockLeaf &&
          r.width >= 240 &&
          r.width <= 860 &&
          r.height >= 120 &&
          r.height <= 720 &&
          t.length <= 1400 &&
          ANTI_ADBLOCK_MODAL_RE.test(t)
        ) {
          chosen = card;
        } else if (r.width >= 180 && r.width <= 1200 && r.height >= 45 && r.height <= 540 && t.length <= 500) {
          if (FAKE_SCAM_WIDGET_RE.test(t) || hasCornerAdLabel(card)) {
            chosen = card;
          }
        }
        card = card.parentElement;
      }
      if (chosen && chosen.isConnected) {
        if (removeOverlayAndUnlockScroll(chosen, isAntiAdblockLeaf)) {
          removedCount++;
        }
      }
    }
  }

  if (removedCount > 0) {
    safeSendMessage({
      type: 'REPORT_SCRIPT_BLOCK',
      count: removedCount,
      url: location.href,
      source: 'cosmetic',
      detailType: 'cosmetic',
    });
  }
}

async function applyCosmeticEngine(): Promise<void> {
  if (!isExtensionContextValid()) return;
  if (isChallengePage()) {
    activeProceduralRules = [];
    injectStaticCss([], []);
    return;
  }
  const config = await getConfig();
  activeConfig = config;
  const hostname = getEffectiveHostname();
  const siteMode = resolveSiteMode(config, hostname);

  syncMainShield(config, siteMode);

  if (!config.enabled || siteMode === 'off' || !config.shields.cosmetic) {
    activeProceduralRules = [];
    injectStaticCss([], []);
    restoreHiddenElements(true, true);
    return;
  }

  if (siteMode !== 'strict') {
    restoreHiddenElements(false, true);
  }

  const isYouTube = hostname === 'youtube.com' || hostname.endsWith('.youtube.com');
  const isSpotify = hostname === 'open.spotify.com';
  const skipGenericGlobalCss = isYouTube || isSpotify;

  const compiled = await getCompiledCosmeticRules(skipGenericGlobalCss);
  const matched = compiled.filter((r) => {
    if (skipGenericGlobalCss && r.domains.length === 0 && !r.procedural && !r.style) return false;
    return cosmeticRuleMatchesHost(r, hostname);
  });

  const exceptions = new Set(matched.filter((r) => r.isException && !r.style).map((r) => r.selector));
  const styleExceptions = new Set(
    matched.filter((r) => r.isException && r.style).map((r) => `${r.selector}|${r.style}`),
  );
  const selectors: string[] = [];
  const styleRules: Array<{ selector: string; style: string }> = [];

  if (!skipGenericGlobalCss) {
    for (const sel of BUILTIN_GLOBAL_SELECTORS) {
      if (!exceptions.has(sel)) selectors.push(sel);
    }
  }
  if (config.shields.judol && !isYouTube && !isSpotify) {
    for (const sel of BUILTIN_JUDOL_SELECTORS) {
      if (!exceptions.has(sel)) selectors.push(sel);
    }
  }
  if (isYouTube && config.shields.youtube) {
    for (const sel of BUILTIN_YOUTUBE_SELECTORS) {
      if (!exceptions.has(sel)) selectors.push(sel);
    }
  }
  if (isSpotify && config.shields.spotify) {
    for (const sel of BUILTIN_SPOTIFY_SELECTORS) {
      if (!exceptions.has(sel)) selectors.push(sel);
    }
  }

  const procedural: CompiledCosmeticRule[] = [];
  for (const rule of matched) {
    if (rule.isException) continue;
    if (rule.style) {
      if (!exceptions.has(rule.selector) && !styleExceptions.has(`${rule.selector}|${rule.style}`)) {
        styleRules.push({ selector: rule.selector, style: rule.style });
      }
      continue;
    }
    if (exceptions.has(rule.selector)) continue;
    if (rule.procedural) {
      procedural.push(rule);
    } else {
      selectors.push(rule.selector);
    }
  }

  activeProceduralRules = procedural;
  injectStaticCss(Array.from(new Set(selectors)), styleRules);
  runProceduralAndJudolScan(normalizeHost(hostname), siteMode);
}

// Relay MAIN world blocked counters to background worker
window.addEventListener('nyx:blocked', (evt: Event) => {
  if (!isExtensionContextValid()) return;
  const detail = (evt as CustomEvent<{ count?: number; url?: string; source?: 'main-shield' | 'cosmetic'; detailType?: string }>).detail;
  safeSendMessage({
    type: 'REPORT_SCRIPT_BLOCK',
    count: detail?.count ?? 1,
    url: detail?.url,
    source: detail?.source ?? 'main-shield',
    detailType: detail?.detailType,
  });
});

// Listen for Picker/Zapper commands from popup
chrome.runtime.onMessage.addListener((msg: { type?: string; mode?: 'pick' | 'zap' }) => {
  if (!isExtensionContextValid()) return;
  if (msg?.type === 'LAUNCH_PICKER' && (msg.mode === 'pick' || msg.mode === 'zap')) {
    launchElementPicker(msg.mode, async (rule) => {
      if (!isExtensionContextValid()) return;
      await chrome.runtime.sendMessage({ type: 'ADD_CUSTOM_RULE', rule });
      await applyCosmeticEngine();
    });
  }
});

// Re-apply when config/compiled rules change
chrome.storage.onChanged.addListener((changes, area) => {
  if (!isExtensionContextValid()) return;
  if (area === 'local' && (changes.nyx_config || changes.nyx_compiled_cosmetic || changes.nyx_compiled_cosmetic_domain)) {
    applyCosmeticEngine().catch(() => {});
  }
});

// Boot immediately at document_start + observe dynamic SPA mutations
const scheduleScan = () => {
  if (!isExtensionContextValid()) {
    domObserver?.disconnect();
    domObserver = null;
    return;
  }
  if (scanScheduled || (!location.protocol.startsWith('http') && location.protocol !== 'about:' && location.protocol !== 'blob:')) return;
  const host = getEffectiveHostname();
  const isSpecialApp =
    host === 'youtube.com' || host.endsWith('.youtube.com') || host === 'open.spotify.com';
  if (isSpecialApp && activeProceduralRules.length === 0) return;

  scanScheduled = true;
  requestAnimationFrame(() => {
    scanScheduled = false;
    if (!isExtensionContextValid()) return;
    if (activeConfig) {
      const siteMode = resolveSiteMode(activeConfig, host);
      runProceduralAndJudolScan(normalizeHost(host), siteMode);
    }
  });
};

if (location.protocol.startsWith('http') || location.protocol === 'about:' || location.protocol === 'blob:') {
  applyCosmeticEngine().catch(() => {});

  const initObserver = () => {
    if (!isExtensionContextValid()) return;
    const root = document.documentElement || document.body;
    if (!root) {
      requestAnimationFrame(initObserver);
      return;
    }
    domObserver = new MutationObserver(scheduleScan);
    domObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'src', 'width', 'height'],
    });
  };
  initObserver();

  window.addEventListener('DOMContentLoaded', scheduleScan);
  window.addEventListener('load', scheduleScan);
  for (const ms of [350, 1000, 2200, 3500, 5500]) {
    window.setTimeout(scheduleScan, ms);
  }
}
