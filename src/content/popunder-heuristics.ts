/**
 * Pure URL & redirect classification helpers shared by main-shield and unit tests.
 */
export const JUDOL_OR_AD_URL_RE =
  /(slot\s*gacor|gacor|maxwin|togel|sbobet|judol|judionline|pragmatic|rtp-?slot|depo\d*|popads|popcash|propellerads|adsterra|highperformanceformat|effectivegatecpm|topcreativeformat|highcpmgate|profitablecpmrate|profitablegatecpm|exoclick|magsrv|juicyads|clickadu|monetag|onclickalgo|tsyndicate|admaven|galaksion|hilltopads|onclkds|al5sm|tzegilo|thaudray|ouphouch|dolohen|nap5k|pemsrv|propu\.sh|in-page-push|acscdn|socialbar|rtmark|shoukigaigoors|gloaphoo|glimtors|trafficstars|trafficjunky|adskeeper|bidgear|adfractal|adexchangeclear|tasterdinger|s\.shopee\.co\.id|shope\.ee|tokopedia\.link|tk\.tokopedia\.com|\/(invoke|pu|popunder)\.js|\/(afu|pop)\.php|[?&](zoneid|zone_id|banid|clickid|click_id|subid|pubid|pzoneid|ymid)=)/i;

export const SAFE_POPUP_HOSTS = [
  'accounts.google.com',
  'appleid.apple.com',
  'login.microsoftonline.com',
  'github.com',
  'discord.com',
  'discord.gg',
  't.me',
  'telegram.me',
  'youtube.com',
  'youtu.be',
  'twitter.com',
  'x.com',
  'facebook.com',
  'instagram.com',
  'paypal.com',
  'drive.google.com',
  'docs.google.com',
  'imgur.com',
  'reddit.com',
  'imdb.com',
  'themoviedb.org',
  'wa.me',
  'api.whatsapp.com',
  'stripe.com',
  'checkout.stripe.com',
];

export const REDIRECT_HINT_RE =
  /(\/(redirect|redir|out|go|away|link|dl|download|login|auth|oauth|sso|pay|checkout|continue|next)\b|[?&](url|u|to|target|dest|destination|redirect|redirect_uri|next|continue|return|returnUrl|goto|link)=)/i;

export function normalizeRootDomain(host: string): string {
  return host.trim().toLowerCase().replace(/^www\./, '');
}

/**
 * Identifies dedicated CAPTCHA / challenge verification origins and paths so
 * runtime shields never alter their native browser environment or DOM.
 */
export function isChallengeContext(hostname: string, pathname = '/', search = ''): boolean {
  const h = hostname.trim().toLowerCase();
  const p = pathname || '/';
  const s = search || '';
  if (
    h === 'challenges.cloudflare.com' ||
    h.endsWith('.challenges.cloudflare.com') ||
    h === 'recaptcha.net' ||
    h.endsWith('.recaptcha.net') ||
    h === 'hcaptcha.com' ||
    h.endsWith('.hcaptcha.com') ||
    (h === 'www.google.com' && p.startsWith('/recaptcha')) ||
    p.startsWith('/cdn-cgi/challenge-platform') ||
    /[?&]__cf_chl_/.test(s)
  ) {
    return true;
  }
  return false;
}

export function isSameSiteUrl(absUrl: string, currentRootDomain: string): boolean {
  try {
    const h = normalizeRootDomain(new URL(absUrl).hostname);
    return (
      Boolean(currentRootDomain) &&
      (h === currentRootDomain || h.endsWith(`.${currentRootDomain}`) || currentRootDomain.endsWith(`.${h}`))
    );
  } catch {
    return false;
  }
}

export function isSafePopupUrl(absUrl: string): boolean {
  try {
    const h = new URL(absUrl).hostname.toLowerCase();
    return SAFE_POPUP_HOSTS.some((safe) => h === safe || h.endsWith(`.${safe}`));
  } catch {
    return false;
  }
}

export function isLikelyRedirectHref(clickedUrl: string, destUrl?: string): boolean {
  if (!clickedUrl) return false;
  if (REDIRECT_HINT_RE.test(clickedUrl)) return true;
  if (destUrl) {
    try {
      const destHost = new URL(destUrl).hostname.toLowerCase();
      if (destHost && decodeURIComponent(clickedUrl).toLowerCase().includes(destHost)) {
        return true;
      }
    } catch {
      // Ignore malformed URI components
    }
  }
  return false;
}

export function matchesClickedTarget(absUrl: string, lastClickedHref: string): boolean {
  return Boolean(
    absUrl &&
      lastClickedHref &&
      (absUrl === lastClickedHref || absUrl.split('#')[0] === lastClickedHref.split('#')[0]),
  );
}

export function isSuspiciousPopunderUrl(
  absUrl: string,
  currentRootDomain: string,
  dynamicBlockedHosts?: ReadonlySet<string>,
): boolean {
  if (!absUrl || isSameSiteUrl(absUrl, currentRootDomain) || isSafePopupUrl(absUrl)) return false;
  if (dynamicBlockedHosts) {
    try {
      const h = new URL(absUrl).hostname.toLowerCase();
      if (dynamicBlockedHosts.has(h)) return true;
    } catch {
      // Ignore invalid URL
    }
  }
  return JUDOL_OR_AD_URL_RE.test(absUrl);
}
