import {
  JUDOL_OR_AD_URL_RE,
  isChallengeContext,
  isLikelyRedirectHref,
  isSafePopupUrl,
  isSameSiteUrl,
  isSuspiciousPopunderUrl as checkSuspiciousPopunderUrl,
  matchesClickedTarget as checkClickedTarget,
  normalizeRootDomain,
} from './popunder-heuristics';

/**
 * NyxBlock MAIN-world Shield
 * Runs in page JS context (document_start) to intercept player JSON, anti-adblock checks,
 * popunders, and Spotify/YouTube ad logic without waiting for isolated-world roundtrips.
 */
(() => {
  if ((window as unknown as Record<string, unknown>).__nyxMainShieldLoaded) return;
  (window as unknown as Record<string, unknown>).__nyxMainShieldLoaded = true;

  interface ShieldRuntimeState {
    enabled: boolean;
    strict: boolean;
    youtube: boolean;
    spotify: boolean;
    judol: boolean;
    popunder: boolean;
  }

  const state: ShieldRuntimeState = {
    enabled: true,
    strict: true,
    youtube: true,
    spotify: true,
    judol: true,
    popunder: true,
  };

  window.addEventListener('nyx:config', (evt: Event) => {
    const detail = (evt as CustomEvent<Partial<ShieldRuntimeState>>).detail;
    if (!detail) return;
    if (typeof detail.enabled === 'boolean') state.enabled = detail.enabled;
    if (typeof detail.strict === 'boolean') state.strict = detail.strict;
    if (typeof detail.youtube === 'boolean') state.youtube = detail.youtube;
    if (typeof detail.spotify === 'boolean') state.spotify = detail.spotify;
    if (typeof detail.judol === 'boolean') state.judol = detail.judol;
    if (typeof detail.popunder === 'boolean') state.popunder = detail.popunder;
  });

  const notifyBlocked = (count = 1, url?: string, detailType?: string) => {
    try {
      window.dispatchEvent(
        new CustomEvent('nyx:blocked', {
          detail: { count, url, source: 'main-shield', detailType },
        }),
      );
    } catch {
      // Ignore cross-realm errors
    }
  };

  const host = (() => {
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
  })();
  const isYouTube = host === 'youtube.com' || host.endsWith('.youtube.com');
  const isSpotify = host === 'open.spotify.com';

  if (isChallengeContext(location.hostname.toLowerCase() || host, location.pathname, location.search)) {
    return;
  }

  const isInterstitialChallengeActive = (): boolean =>
    Boolean(
      (window as unknown as Record<string, unknown>)._cf_chl_opt ||
        document.getElementById('challenge-form') ||
        document.querySelector('script[src*="/cdn-cgi/challenge-platform"]'),
    );

  // ============================================================================
  // 1. GENERAL ANTI-ADBLOCK & ANTI-POPUNDER / JUDOL TRAP SHIELD
  // ============================================================================
  const AD_PROBE_FETCH_RE =
    /(^https?:\/\/([^/]+\.)?(googlesyndication\.com|doubleclick\.net|googletagservices\.com|googleadservices\.com|amazon-adsystem\.com|adservice\.google\.|fundingchoicesmessages\.google\.com|getadmiral\.com)(\/|$)|\/(ads|adframe|adscript|prebid|show_ads|adsense|adsbygoogle|gpt|apstag|conversion)\.js([?#]|$))/i;
  const EMPTY_VAST_XML = '<?xml version="1.0" encoding="UTF-8"?><VAST version="3.0"></VAST>';
  const blockedVastUrls = new Set<string>();
  const dynamicBlockedHosts = new Set<string>();

  const sanitizeAdSettingsObj = (obj: unknown): boolean => {
    if (!obj || typeof obj !== 'object') return false;
    const ads = (obj as Record<string, unknown>).ads as Record<string, unknown> | undefined;
    if (!ads || typeof ads !== 'object') return false;
    if (!('vastUrl' in ads) && !('playButtonUrl' in ads) && !('preroll' in ads)) return false;

    let changed = false;
    if (typeof ads.vastUrl === 'string' && ads.vastUrl) {
      blockedVastUrls.add(ads.vastUrl);
      ads.vastUrl = '';
      changed = true;
    }
    if (typeof ads.playButtonUrl === 'string' && ads.playButtonUrl) {
      try {
        const h = new URL(ads.playButtonUrl).hostname.toLowerCase();
        if (h) dynamicBlockedHosts.add(h);
      } catch {
        // ignore invalid URL
      }
      ads.playButtonUrl = '';
      changed = true;
    }
    for (const flag of ['preroll', 'movie', 'episode', 'series', 'comments']) {
      if (ads[flag] === true) {
        ads[flag] = false;
        changed = true;
      }
    }
    if (changed) notifyBlocked();
    return changed;
  };

  const installDynamicLoaderGuard = () => {
    // 1. Neutralize no-cors/probe fetch checks (including %2E-encoded filenames like show_ads%2Ejs / gpt%2Ejs)
    if (typeof window.fetch === 'function') {
      const origGenFetch = window.fetch.bind(window);
      try {
        window.fetch = function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
          if (state.enabled) {
            try {
              const rawUrl =
                typeof input === 'string'
                  ? input
                  : input && typeof input === 'object' && 'url' in input && typeof (input as Request).url === 'string'
                    ? (input as Request).url
                    : String(input);
              let decodedUrl = rawUrl;
              try {
                decodedUrl = decodeURIComponent(rawUrl);
              } catch {
                // keep rawUrl if malformed URI escapes
              }
              if (AD_PROBE_FETCH_RE.test(decodedUrl) || AD_PROBE_FETCH_RE.test(rawUrl)) {
                return Promise.resolve(new Response('', { status: 200, statusText: 'OK' }));
              }
              if (state.judol && !isYouTube && !isSpotify) {
                if (blockedVastUrls.has(rawUrl) || /\/idlix\.xml(?:[?#]|$)|[?&]vast/i.test(rawUrl)) {
                  notifyBlocked(1, rawUrl, 'vast');
                  return Promise.resolve(
                    new Response(EMPTY_VAST_XML, {
                      status: 200,
                      headers: { 'Content-Type': 'application/xml' },
                    }),
                  );
                }
                if (/\/api\/admin\/settings\/public(?:[?#]|$)/i.test(rawUrl)) {
                  return origGenFetch(input, init).then(async (resp) => {
                    try {
                      if (!resp.ok) return resp;
                      const data = await resp.clone().json();
                      if (sanitizeAdSettingsObj(data)) {
                        return new Response(JSON.stringify(data), {
                          status: resp.status,
                          statusText: resp.statusText,
                          headers: resp.headers,
                        });
                      }
                    } catch {
                      // ignore non-json responses
                    }
                    return resp;
                  });
                }
                if (/\.xml(?:[?#]|$)/i.test(rawUrl)) {
                  return origGenFetch(input, init).then(async (resp) => {
                    try {
                      if (!resp.ok) return resp;
                      const txt = await resp.clone().text();
                      if (/<VAST[\s>]/i.test(txt) && /<(Ad|VASTAdTagURI|MediaFile)[\s>]/i.test(txt)) {
                        notifyBlocked(1, rawUrl, 'vast');
                        return new Response(EMPTY_VAST_XML, {
                          status: resp.status,
                          statusText: resp.statusText,
                          headers: resp.headers,
                        });
                      }
                    } catch {
                      // ignore text read failures
                    }
                    return resp;
                  });
                }
              }
            } catch {
              // ignore non-stringable inputs
            }
          }
          return origGenFetch(input, init);
        };
      } catch {
        // ignore
      }
    }

    // 2. Block unprompted fake notification/push-ad traps
    if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
      const origReqPerm = Notification.requestPermission.bind(Notification);
      try {
        Notification.requestPermission = function (cb?: NotificationPermissionCallback) {
          if (state.enabled && state.strict && state.judol) {
            notifyBlocked();
            if (typeof cb === 'function') {
              try {
                cb('denied');
              } catch {
                // ignore
              }
            }
            return Promise.resolve('denied' as NotificationPermission);
          }
          return origReqPerm(cb);
        };
      } catch {
        // ignore
      }
    }

    // 3. Intercept dynamic <script> injections pointing to rotating ad-loader URLs
    const origCreateEl = document.createElement.bind(document);
    try {
      document.createElement = function (tagName: string, options?: ElementCreationOptions): HTMLElement {
        const el = origCreateEl(tagName, options);
        if (typeof tagName === 'string' && tagName.toLowerCase() === 'script' && state.enabled && state.judol) {
          try {
            let blockedSrc = '';
            const desc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
            if (desc?.set && desc?.get) {
              Object.defineProperty(el, 'src', {
                configurable: true,
                get: () => blockedSrc || desc.get!.call(el),
                set: (val: string) => {
                  if (state.enabled && state.judol && JUDOL_OR_AD_URL_RE.test(String(val))) {
                    blockedSrc = String(val);
                    notifyBlocked();
                    return;
                  }
                  desc.set!.call(el, val);
                },
              });
            }
            const origSetAttr = el.setAttribute.bind(el);
            el.setAttribute = function (name: string, value: string) {
              if (name.toLowerCase() === 'src' && state.enabled && state.judol && JUDOL_OR_AD_URL_RE.test(String(value))) {
                blockedSrc = String(value);
                notifyBlocked();
                return;
              }
              return origSetAttr(name, value);
            };
          } catch {
            // ignore
          }
        }
        return el;
      };
    } catch {
      // ignore
    }

    // 4. Intercept WebSocket connections to known ad/push networks safely without crashing caller scripts
    if (typeof window.WebSocket === 'function') {
      const OrigWS = window.WebSocket;
      try {
        const PatchedWebSocket = function (url: string | URL, protocols?: string | string[]) {
          let urlStr = '';
          try {
            urlStr = String(url);
          } catch {
            // ignore
          }
          if (urlStr && state.enabled && state.judol && JUDOL_OR_AD_URL_RE.test(urlStr)) {
            notifyBlocked();
            const noop = () => {};
            const mockWs: Record<string, unknown> = {
              url: urlStr,
              readyState: 3,
              bufferedAmount: 0,
              extensions: '',
              protocol: '',
              binaryType: 'blob',
              onopen: null,
              onmessage: null,
              onerror: null,
              onclose: null,
              send: noop,
              close: noop,
              addEventListener: noop,
              removeEventListener: noop,
              dispatchEvent: () => false,
            };
            window.setTimeout(() => {
              try {
                if (typeof mockWs.onclose === 'function') {
                  (mockWs.onclose as (ev: CloseEvent) => void)(new CloseEvent('close', { wasClean: false, code: 1006 }));
                }
              } catch {
                // ignore
              }
            }, 10);
            return mockWs as unknown as WebSocket;
          }
          return protocols ? new OrigWS(url, protocols) : new OrigWS(url);
        } as unknown as typeof WebSocket;
        PatchedWebSocket.prototype = OrigWS.prototype;
        Object.assign(PatchedWebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
        window.WebSocket = PatchedWebSocket;
      } catch {
        // ignore
      }
    }
  };

  const installBaitStubs = () => {
    const noop = () => {};
    const fakeDetect = {
      onDetected: noop,
      onNotDetected: (cb?: () => void) => {
        try {
          cb?.();
        } catch {
          // ignore
        }
        return fakeDetect;
      },
      check: noop,
      setOption: () => fakeDetect,
    };

    try {
      const w = window as unknown as Record<string, unknown>;
      Object.defineProperty(window, 'canRunAds', { get: () => true, set: noop, configurable: true });
      Object.defineProperty(window, 'isAdBlockActive', { get: () => false, set: noop, configurable: true });
      Object.defineProperty(window, 'hasAdBlock', { get: () => false, set: noop, configurable: true });
      Object.defineProperty(window, '__adblocker', { get: () => false, set: noop, configurable: true });
      Object.defineProperty(window, 'adblockDetected', { value: noop, writable: true, configurable: true });
      if (!w.blockAdBlock) w.blockAdBlock = fakeDetect;
      if (!w.fuckAdBlock) w.fuckAdBlock = fakeDetect;
      if (!w.sniffAdBlock) w.sniffAdBlock = fakeDetect;
    } catch {
      // Ignore if host page already locked the property
    }
  };

  const installPopunderShield = () => {
    let lastAnchorClickTime = 0;
    let lastClickedHref = '';
    let lastClickedAnchorHasRealHref = false;
    let lastPointerTime = 0;
    let lastInteractInPlayer = false;
    let lastInteractExplicitControl = false;
    let lastFormSubmitTime = 0;
    let pendingPointerAnchor: HTMLAnchorElement | null = null;
    let pendingPointerOrigHref = '';
    let pendingPointerTargetAttr = '';
    let pendingPointerTime = 0;

    const PLAYER_ROOT_SEL =
      ".plyr, .jwplayer, .video-js, #movie_player, .html5-video-player, .vjs-tech, [class*='video-player' i], [id*='video-player' i]";
    const PLAYER_CONTROL_SEL = ".plyr__controls, .vjs-control-bar, .jw-controls, [role='slider']";
    const currentRootDomain = normalizeRootDomain(host);
    const resolveAbsUrl = (raw: string): string => {
      try {
        return new URL(raw, location.href).href;
      } catch {
        return raw;
      }
    };
    const isSameSite = (absUrl: string): boolean => isSameSiteUrl(absUrl, currentRootDomain);
    const isSuspiciousPopunderUrl = (absUrl: string): boolean =>
      checkSuspiciousPopunderUrl(absUrl, currentRootDomain, dynamicBlockedHosts);
    const matchesClickedTarget = (absUrl: string): boolean => checkClickedTarget(absUrl, lastClickedHref);
    const isInsidePlayer = (el: Element | null): boolean => Boolean(el?.closest?.('video') || el?.closest?.(PLAYER_ROOT_SEL));
    const isExplicitControl = (el: Element | null): boolean =>
      Boolean(el?.closest?.("button, input[type='button'], input[type='submit'], [role='button']"));

    const inspectInvisibleOverlay = (e: Event): boolean => {
      if (!state.judol || isYouTube || isSpotify) return false;
      const target = e.target as HTMLElement | null;
      if (!target || typeof target.getBoundingClientRect !== 'function') return false;
      if (
        target === document.body ||
        target === document.documentElement ||
        /^(VIDEO|AUDIO|IMG|INPUT|TEXTAREA|SELECT|BUTTON|CANVAS)$/.test(target.tagName) ||
        target.closest(PLAYER_CONTROL_SEL) ||
        target.querySelector('video, img, input, button, form')
      ) {
        return false;
      }
      const rect = target.getBoundingClientRect();
      const style = window.getComputedStyle?.(target);
      if (!style) return false;

      const anchor = target.closest('a');
      const href = anchor?.getAttribute('href') ?? '';
      const isEmptyText = (target.textContent?.trim().length ?? 0) === 0;
      const isPositioned = style.position === 'fixed' || style.position === 'absolute';
      const isTransparent =
        Number(style.opacity) <= 0.05 ||
        ((style.backgroundColor === 'rgba(0, 0, 0, 0)' || style.backgroundColor === 'transparent') && isEmptyText);
      const isHighZ = Number(style.zIndex) > 999;

      const coversScreen = rect.width >= window.innerWidth * 0.45 && rect.height >= window.innerHeight * 0.45;
      const coversPlayer =
        rect.width >= 180 &&
        rect.height >= 100 &&
        Boolean(target.closest(PLAYER_ROOT_SEL) || target.parentElement?.querySelector(`video, iframe, ${PLAYER_ROOT_SEL}`));
      const isOverlayAnchor =
        Boolean(anchor) &&
        isPositioned &&
        isEmptyText &&
        rect.width >= 40 &&
        rect.height >= 40 &&
        Boolean(anchor?.href && anchor.href.startsWith('http') && !isSameSite(anchor.href) && !isSafePopupUrl(anchor.href));

      if (!coversScreen && !coversPlayer && !isOverlayAnchor) return false;

      if (isPositioned && (isTransparent || isHighZ || isOverlayAnchor)) {
        if (!anchor || (href && !href.startsWith('#') && !href.startsWith('/'))) {
          e.preventDefault();
          e.stopImmediatePropagation();
          target.remove();
          notifyBlocked();
          return true;
        }
      }
      return false;
    };

    const onPointerDown = (e: Event) => {
      if (!state.enabled) return;
      try {
        const target = e.target as Element | null;
        lastPointerTime = Date.now();
        lastInteractInPlayer = isInsidePlayer(target);
        lastInteractExplicitControl = isExplicitControl(target);
        if (inspectInvisibleOverlay(e)) return;
        const anchor = target?.closest?.('a');
        if (anchor instanceof HTMLAnchorElement) {
          const rawHref = anchor.getAttribute('href') ?? '';
          if (rawHref && !rawHref.startsWith('#') && !rawHref.startsWith('javascript:')) {
            pendingPointerAnchor = anchor;
            pendingPointerOrigHref = anchor.href;
            pendingPointerTargetAttr = anchor.getAttribute('target') ?? '';
            pendingPointerTime = Date.now();
          }
        } else {
          pendingPointerAnchor = null;
          pendingPointerTargetAttr = '';
        }
      } catch {
        // ignore
      }
    };

    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('mousedown', onPointerDown, true);
    window.addEventListener(
      'keydown',
      (e) => {
        if (!state.enabled) return;
        const ke = e as KeyboardEvent;
        if (ke.key === 'Enter' || ke.key === ' ') {
          lastPointerTime = Date.now();
          const target = e.target as Element | null;
          lastInteractInPlayer = isInsidePlayer(target);
          lastInteractExplicitControl = isExplicitControl(target);
        }
      },
      true,
    );
    window.addEventListener(
      'submit',
      () => {
        lastFormSubmitTime = Date.now();
      },
      true,
    );

    window.addEventListener(
      'click',
      (e) => {
        if (!state.enabled) return;
        try {
          const target = e.target as Element | null;
          lastPointerTime = Date.now();
          lastInteractInPlayer = isInsidePlayer(target);
          lastInteractExplicitControl = isExplicitControl(target);
          if (inspectInvisibleOverlay(e)) return;

          const anchor = target?.closest?.('a');
          if (anchor instanceof HTMLAnchorElement) {
            if (
              state.popunder &&
              state.strict &&
              !isYouTube &&
              !isSpotify &&
              pendingPointerAnchor === anchor &&
              Date.now() - pendingPointerTime < 1500 &&
              pendingPointerOrigHref &&
              isSameSite(pendingPointerOrigHref) &&
              anchor.href !== pendingPointerOrigHref &&
              !isSameSite(anchor.href) &&
              !isSafePopupUrl(anchor.href)
            ) {
              anchor.href = pendingPointerOrigHref;
              if (pendingPointerTargetAttr) anchor.setAttribute('target', pendingPointerTargetAttr);
              else anchor.removeAttribute('target');
              notifyBlocked();
            }

            const href = anchor.href || '';
            const rawHref = anchor.getAttribute('href') || '';
            const isThirdParty = href.startsWith('http') && !isSameSite(href) && !isSafePopupUrl(href);
            const isInvisibleAnchor = (() => {
              const r = anchor.getBoundingClientRect();
              const s = window.getComputedStyle(anchor);
              return r.width === 0 || r.height === 0 || s.opacity === '0' || s.visibility === 'hidden';
            })();
            const isBlankAdClick =
              state.popunder &&
              isThirdParty &&
              anchor.target === '_blank' &&
              (isInvisibleAnchor ||
                (isInsidePlayer(anchor) && (anchor.textContent?.trim().length ?? 0) === 0));

            if ((state.judol && isSuspiciousPopunderUrl(href)) || isBlankAdClick) {
              e.preventDefault();
              e.stopImmediatePropagation();
              if (isBlankAdClick) anchor.remove();
              notifyBlocked(1, href, 'popunder');
              return;
            }
            lastAnchorClickTime = Date.now();
            lastClickedHref = href;
            lastClickedAnchorHasRealHref = Boolean(rawHref && !rawHref.startsWith('#') && !rawHref.startsWith('javascript:'));
          }
        } catch {
          // ignore
        }
      },
      true,
    );

    const makeDummyWindow = (urlStr: string): Window => {
      const dummy = {
        closed: false,
        focus: () => {},
        blur: () => {},
        close: () => {
          dummy.closed = true;
        },
        location: { href: urlStr || 'about:blank' },
        document: { write: () => {}, close: () => {}, open: () => {} },
      };
      return dummy as unknown as Window;
    };

    const origOpen = window.open.bind(window);
    try {
      window.open = function (url?: string | URL, target?: string, features?: string): Window | null {
        if (!state.enabled || !state.popunder || isInterstitialChallengeActive()) {
          return origOpen(url, target, features);
        }

        try {
          const rawUrl = url ? String(url) : '';
          const absUrl = rawUrl ? resolveAbsUrl(rawUrl) : '';
          const sinceClick = Date.now() - lastAnchorClickTime;
          const sincePointer = Date.now() - lastPointerTime;
          const sinceForm = Date.now() - lastFormSubmitTime;
          const hasRecentGesture = sincePointer <= 2000 || sinceForm <= 2000;

          const isSuspiciousUrl = !rawUrl || rawUrl === 'about:blank' || isSuspiciousPopunderUrl(absUrl);
          const isAllowedTarget =
            isSameSite(absUrl) ||
            isSafePopupUrl(absUrl) ||
            (sinceClick < 1500 && (matchesClickedTarget(absUrl) || isLikelyRedirectHref(lastClickedHref, absUrl)));

          const hijackedAnchorClick =
            !isYouTube &&
            !isSpotify &&
            sinceClick < 1500 &&
            lastClickedAnchorHasRealHref &&
            isSameSite(lastClickedHref) &&
            !isLikelyRedirectHref(lastClickedHref, absUrl) &&
            !matchesClickedTarget(absUrl) &&
            !isSafePopupUrl(absUrl);
          const isPlayerTrapPopup =
            !isYouTube && !isSpotify && !isAllowedTarget && lastInteractInPlayer && !lastInteractExplicitControl;
          const blockedByUnsolicited =
            !isYouTube && !isSpotify && !isAllowedTarget && !hasRecentGesture;

          if (isSuspiciousUrl || hijackedAnchorClick || isPlayerTrapPopup || blockedByUnsolicited) {
            notifyBlocked(1, absUrl || rawUrl, 'popunder');
            return makeDummyWindow(rawUrl);
          }
        } catch {
          // ignore guard errors
        }

        return origOpen(url, target, features);
      };
    } catch {
      // Ignore if host locked window.open
    }

    const origAnchorClick = HTMLAnchorElement.prototype.click;
    try {
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        if (state.enabled && state.popunder && !isYouTube && !isSpotify) {
          try {
            const href = this.href || '';
            if (href.startsWith('http') && !this.hasAttribute('download')) {
              const sinceClick = Date.now() - lastAnchorClickTime;
              const rect = this.getBoundingClientRect();
              const isHiddenSynthetic =
                !this.isConnected ||
                rect.width === 0 ||
                rect.height === 0 ||
                window.getComputedStyle(this).opacity === '0';
              const isHijack =
                isSuspiciousPopunderUrl(href) ||
                (!isSameSite(href) &&
                  !isSafePopupUrl(href) &&
                  (isHiddenSynthetic ||
                    (state.strict &&
                      sinceClick < 1500 &&
                      lastClickedAnchorHasRealHref &&
                      isSameSite(lastClickedHref) &&
                      !isLikelyRedirectHref(lastClickedHref, href) &&
                      !matchesClickedTarget(href))));
              if (isHijack) {
                notifyBlocked(1, href, 'popunder');
                return;
              }
            }
          } catch {
            // ignore
          }
        }
        return origAnchorClick.call(this);
      };
    } catch {
      // ignore
    }

    const origFormSubmit = HTMLFormElement.prototype.submit;
    try {
      HTMLFormElement.prototype.submit = function (this: HTMLFormElement) {
        if (state.enabled && state.popunder && !isYouTube && !isSpotify) {
          try {
            const action = this.action ? resolveAbsUrl(this.action) : '';
            if (
              this.target === '_blank' &&
              action.startsWith('http') &&
              !isSameSite(action) &&
              !isSafePopupUrl(action) &&
              (isSuspiciousPopunderUrl(action) || !this.isConnected)
            ) {
              notifyBlocked(1, action, 'popunder');
              return;
            }
          } catch {
            // ignore
          }
        }
        return origFormSubmit.call(this);
      };
    } catch {
      // ignore
    }

    const origDispatchEvent = EventTarget.prototype.dispatchEvent;
    try {
      EventTarget.prototype.dispatchEvent = function (this: EventTarget, evt: Event): boolean {
        if (
          state.enabled &&
          state.popunder &&
          !isYouTube &&
          !isSpotify &&
          this instanceof HTMLAnchorElement &&
          evt?.type === 'click'
        ) {
          try {
            const href = this.href || '';
            if (
              href.startsWith('http') &&
              !isSameSite(href) &&
              !isSafePopupUrl(href) &&
              (!this.isConnected || isSuspiciousPopunderUrl(href))
            ) {
              evt.preventDefault?.();
              notifyBlocked(1, href, 'popunder');
              return false;
            }
          } catch {
            // ignore
          }
        }
        return origDispatchEvent.call(this, evt);
      };
    } catch {
      // ignore
    }

    const nav = (window as unknown as { navigation?: EventTarget }).navigation;
    if (nav && !isYouTube && !isSpotify) {
      nav.addEventListener('navigate', (evt: Event) => {
        if (!state.enabled || !state.popunder || isInterstitialChallengeActive()) return;
        try {
          const navEvt = evt as Event & {
            cancelable: boolean;
            navigationType?: string;
            destination?: { url?: string };
          };
          if (!navEvt.cancelable || navEvt.navigationType === 'reload' || navEvt.navigationType === 'traverse') return;
          const dest = navEvt.destination?.url || '';
          if (!dest.startsWith('http')) return;

          if (isSuspiciousPopunderUrl(dest)) {
            navEvt.preventDefault();
            notifyBlocked(1, dest, 'redirect');
            return;
          }

          if (!isSameSite(dest) && !isSafePopupUrl(dest)) {
            const now = Date.now();
            const sinceAnchor = now - lastAnchorClickTime;
            const sincePointer = now - lastPointerTime;

            const isExpectedRedirect = isLikelyRedirectHref(lastClickedHref, dest);
            const hijackedRealLink =
              sinceAnchor < 1500 &&
              lastClickedAnchorHasRealHref &&
              isSameSite(lastClickedHref) &&
              !isExpectedRedirect &&
              !matchesClickedTarget(dest);
            const playerTapNav =
              lastInteractInPlayer &&
              !lastInteractExplicitControl &&
              sincePointer < 1500 &&
              !matchesClickedTarget(dest);

            if (hijackedRealLink || playerTapNav) {
              navEvt.preventDefault();
              notifyBlocked(1, dest, 'redirect');
            }
          }
        } catch {
          // ignore
        }
      });
    }
  };

  if (!isYouTube && !isSpotify) {
    installBaitStubs();
    installDynamicLoaderGuard();

    // Inspect open/closed Shadow DOM hosts (including custom tags) for Social Bar / Monetag / Fake Download / Anti-Adblock widgets
    const SHADOW_ANTI_ADB_RE =
      /(adblock(er)?\s*detected|disable\s+(your\s+)?adblock(er)?|how\s+to\s+disable\s+(your\s+)?adblock(er)?|we\s+rely\s+on\s+ads|i'?ve\s+disabled\s+it[\s\S]{0,160}reload)/i;
    const SHADOW_SCAM_RE =
      /(congratulations!?|bonus has been approved|get bonus|claim your|you have won|spin and win|browser recommended|install opera|free vpn|to continue watching|adblock(er)?\s*detected|disable\s+(your\s+)?adblock(er)?|how\s+to\s+disable\s+(your\s+)?adblock(er)?|we\s+rely\s+on\s+ads|i'?ve\s+disabled\s+it[\s\S]{0,160}reload|check the box|not a robot|shop now|install now|play now|download now|preparing your download link|generating your download link|your download link is ready|please wait a few seconds[\s\S]{0,80}download|fast mirror download|fast download[\s\S]{0,120}(high[- ]speed|no waiting|hd quality|download now|sponsored)|high[- ]speed (download|server)|no waiting\s*[·•|-]|download speed[\s\S]{0,40}same file|use fast server|download as[\s\S]{0,40}(zip|rar|7z|tar)|opens on phone and pc|download (zip|rar|apk)|free\s*[·•|-]\s*fast\s*[·•|-]\s*direct|direct\s*[·•|-]\s*no sign-?up)/i;
    const SHADOW_AD_LABEL_RE = />\s*(ad|ads|iklan|sponsored)\s*<\/[a-z0-9-]+>/i;
    const origAttachShadow = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (init: ShadowRootInit): ShadowRoot {
      const root = origAttachShadow.call(this, init);
      if (state.enabled && state.strict && state.judol) {
        const inspectShadow = () => {
          if (!state.enabled || !state.strict || !state.judol || isInterstitialChallengeActive()) return;
          try {
            const html = root.innerHTML || '';
            const txt = root.textContent || '';
            const hostEl = this instanceof Element ? this : null;
            const hostMarker = hostEl
              ? `${hostEl.id || ''} ${typeof hostEl.className === 'string' ? hostEl.className : ''}`
              : '';
            if (
              /cf-turnstile|cf-chl|turnstile|g-recaptcha|h-captcha/i.test(hostMarker) ||
              Boolean(hostEl?.closest?.('.cf-turnstile, .g-recaptcha, .h-captcha, [id*="cf-chl" i]')) ||
              html.includes('google.com/recaptcha') ||
              html.includes('recaptcha.net') ||
              html.includes('hcaptcha.com') ||
              html.includes('challenges.cloudflare.com') ||
              html.includes('cf-chl')
            ) {
              return;
            }
            const hasFixedCss = /position\s*:\s*(fixed|sticky)/i.test(html);
            const isAntiAdbShadow = SHADOW_ANTI_ADB_RE.test(txt) && txt.length <= 2500;
            const hasScamText = isAntiAdbShadow || SHADOW_SCAM_RE.test(txt);
            const hasCornerLabel =
              (SHADOW_AD_LABEL_RE.test(html) ||
                Array.from(root.querySelectorAll('*')).some((el) => {
                  if (el.children.length > 0) return false;
                  const t = el.textContent?.trim() ?? '';
                  return /^(ad|ads|iklan|sponsored)$/i.test(t);
                })) &&
              (/\b(download|fast|server|zip|rar|shop|install|play|visit)\b/i.test(txt) || /<(a|button|iframe)\b/i.test(html));
            const hasAdContent =
              JUDOL_OR_AD_URL_RE.test(html) ||
              hasCornerLabel ||
              (hasFixedCss && (/<a\b|<img\b|<iframe\b/i.test(html) || hasScamText));

            if (hasScamText || hasAdContent) {
              shadowObs.disconnect();
              if (isAntiAdbShadow && this instanceof HTMLElement) {
                // Keep anti-adblock host attached off-screen so anti-tamper watchdogs don't blank document.body
                this.dataset.nyxAdbHidden = '1';
                this.style.setProperty('visibility', 'hidden', 'important');
                this.style.setProperty('opacity', '0', 'important');
                this.style.setProperty('pointer-events', 'none', 'important');
                this.style.setProperty('position', 'fixed', 'important');
                this.style.setProperty('left', '-99999px', 'important');
                this.style.setProperty('top', '-99999px', 'important');
                this.style.setProperty('width', '1px', 'important');
                this.style.setProperty('height', '1px', 'important');
                this.style.setProperty('overflow', 'hidden', 'important');
                this.style.setProperty('z-index', '-2147483647', 'important');
              } else {
                try {
                  this.setAttribute('data-nyx-shadow', '1');
                } catch {
                  // ignore
                }
                root.innerHTML = '';
                this.remove();
              }
              if (document.body) {
                if (getComputedStyle(document.body).overflow === 'hidden') {
                  document.body.dataset.nyxBodyUnlocked = '1';
                  document.body.style.setProperty('overflow', 'auto', 'important');
                }
                if (getComputedStyle(document.body).pointerEvents === 'none') {
                  document.body.dataset.nyxBodyUnlocked = '1';
                  document.body.style.setProperty('pointer-events', 'auto', 'important');
                }
              }
              if (document.documentElement && getComputedStyle(document.documentElement).overflow === 'hidden') {
                document.documentElement.dataset.nyxBodyUnlocked = '1';
                document.documentElement.style.setProperty('overflow', 'auto', 'important');
              }
              notifyBlocked();
            }
          } catch {
            // ignore
          }
        };

        const shadowObs = new MutationObserver(inspectShadow);
        shadowObs.observe(root, { childList: true, subtree: true, characterData: true });
        setTimeout(inspectShadow, 0);
        setTimeout(inspectShadow, 150);
        setTimeout(inspectShadow, 600);
        setTimeout(inspectShadow, 1500);
      }
      return root;
    };

    // Propagate window.open / attachShadow / anchor.click hooks into hidden same-origin iframes (anti-realm bypass)
    const patchGeneralIframeRealm = (iframe: HTMLIFrameElement) => {
      if (!iframe || iframe.tagName !== 'IFRAME') return;
      try {
        const frameMeta = `${iframe.getAttribute('src') || ''} ${iframe.id || ''} ${iframe.className || ''} ${iframe.title || ''}`;
        if (/(cloudflare|turnstile|cf-chl|recaptcha|hcaptcha)/i.test(frameMeta)) return;
        if (iframe.hasAttribute('sandbox') && !iframe.sandbox?.contains?.('allow-scripts')) return;
        const win = iframe.contentWindow;
        if (!win || win === window) return;
        const w = win as unknown as {
          open?: typeof window.open;
          Element?: typeof window.Element;
          HTMLAnchorElement?: typeof window.HTMLAnchorElement;
          HTMLFormElement?: typeof window.HTMLFormElement;
          EventTarget?: typeof window.EventTarget;
          __nyxGenPatched?: boolean;
        };
        if (w.__nyxGenPatched) return;
        w.__nyxGenPatched = true;
        w.open = window.open;
        if (w.Element?.prototype) w.Element.prototype.attachShadow = Element.prototype.attachShadow;
        if (w.HTMLAnchorElement?.prototype) w.HTMLAnchorElement.prototype.click = HTMLAnchorElement.prototype.click;
        if (w.HTMLFormElement?.prototype) w.HTMLFormElement.prototype.submit = HTMLFormElement.prototype.submit;
        if (w.EventTarget?.prototype) w.EventTarget.prototype.dispatchEvent = EventTarget.prototype.dispatchEvent;
      } catch {
        // Cross-origin or sandboxed iframe
      }
    };

    try {
      const origGenAppend = Node.prototype.appendChild;
      Node.prototype.appendChild = function <T extends Node>(node: T): T {
        const res = origGenAppend.call(this, node) as T;
        try {
          if (node && (node as unknown as HTMLElement).tagName === 'IFRAME') {
            patchGeneralIframeRealm(node as unknown as HTMLIFrameElement);
          }
        } catch {
          // ignore
        }
        return res;
      };

      const origGenInsert = Node.prototype.insertBefore;
      Node.prototype.insertBefore = function <T extends Node>(node: T, child: Node | null): T {
        const res = origGenInsert.call(this, node, child) as T;
        try {
          if (node && (node as unknown as HTMLElement).tagName === 'IFRAME') {
            patchGeneralIframeRealm(node as unknown as HTMLIFrameElement);
          }
        } catch {
          // ignore
        }
        return res;
      };
    } catch {
      // ignore
    }

    // Fallback: fast-skip inline pre-roll web-ad video if mounted before/despite VAST interception
    const fastSkipWebAd = () => {
      if (!state.enabled || !state.judol) return;
      const adVideo = document.querySelector<HTMLVideoElement>('video[data-web-ad-controls-overlay="true"]');
      if (!adVideo) return;
      adVideo.muted = true;
      try {
        if (Number.isFinite(adVideo.duration) && adVideo.duration > 0.2 && adVideo.currentTime < adVideo.duration - 0.1) {
          adVideo.currentTime = adVideo.duration;
        }
        adVideo.playbackRate = 16;
      } catch {
        // ignore seek errors
      }
      const skipBtn = document.querySelector<HTMLElement>('button[data-web-ad-chrome="true"]:not([disabled])');
      if (skipBtn && /skip|lewati/i.test(skipBtn.textContent || '')) {
        skipBtn.click();
        notifyBlocked();
      }
    };
    window.setInterval(fastSkipWebAd, 250);
  }
  installPopunderShield();

  // ============================================================================
  // 2. YOUTUBE OVERPOWER SHIELD
  // ============================================================================
  if (isYouTube) {
    // 1. Boost YouTube's artificial setTimeout delay (mirrors uAssets nano-stb [native code] 17000 0.001)
    const origSetTimeout = window.setTimeout.bind(window);
    window.setTimeout = function (
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ): number {
      let delay = timeout;
      if (
        state.enabled &&
        state.youtube &&
        typeof delay === 'number' &&
        delay >= 15000 &&
        delay <= 20000 &&
        typeof handler === 'function' &&
        String(handler).includes('[native code]')
      ) {
        delay = Math.max(1, Math.round(delay * 0.001));
      }
      return origSetTimeout(handler, delay, ...args);
    } as typeof window.setTimeout;

    // 2. Neutralize YouTube's abnormality promise handler + uAssets anti-delay/anti-buffering recovery
    const origPromiseThen = Promise.prototype.then;
    Promise.prototype.then = new Proxy(origPromiseThen, {
      apply(target, thisArg, argArray) {
        if (state.enabled && state.youtube) {
          const onFulfilled = argArray[0];
          if (typeof onFulfilled === 'function' && String(onFulfilled).includes('onAbnormalityDetected')) {
            argArray[0] = () => {};
          }
        }
        return Reflect.apply(target, thisArg, argArray);
      },
    });

    // uAssets quick-fixes: instant recovery from YouTube's anti-adblock buffering delay & SSAP ads
    type YtPlayerEl = HTMLElement & {
      getPlayerResponse?: () => Record<string, any> | undefined;
      getStatsForNerds?: () => Record<string, any> | undefined;
      getProgressState?: () => { current: number; duration: number; loaded: number } | undefined;
      getPlayerStateObject?: () => { isBuffering?: boolean } | undefined;
      getPlaylistId?: () => string | null;
      loadVideoById?: (videoId: string, startSeconds?: number) => void;
      seekTo?: (seconds: number) => void;
    };

    const isEmbed = location.href.startsWith('https://www.youtube.com/embed/');
    const defaultFallbacks = isEmbed ? ['channel', 'eafg'] : ['channel', 'yahi', 'inline', 'oaeb'];
    let fallbackQueue = [...defaultFallbacks];
    let needsReload = false;
    let baseUserAgent: string | null = null;

    const getYtClient = (): Record<string, any> | null => {
      const ytcfg = (window as unknown as Record<string, any>).ytcfg;
      return ytcfg?.data_?.INNERTUBE_CONTEXT?.client ?? null;
    };

    const setUaTag = (tag: string) => {
      const client = getYtClient();
      if (!client || typeof client.userAgent !== 'string') return;
      if (baseUserAgent === null) {
        baseUserAgent = client.userAgent.replace(/; (adunit|channel|inline|yahi|oaeb|eafg|yaf4)\b/g, '');
      }
      if (tag) {
        const prefix = baseUserAgent.match(/Mozilla\/5\.0 \([^)]+/)?.[0];
        client.userAgent = prefix ? baseUserAgent.replace(prefix, `${prefix}; ${tag}`) : baseUserAgent;
      } else {
        client.userAgent = baseUserAgent;
      }
    };

    const readPlayerState = () => {
      const player = document.getElementById('movie_player') as YtPlayerEl | null;
      return {
        player,
        response: player?.getPlayerResponse?.(),
        stats: player?.getStatsForNerds?.(),
        progress: player?.getProgressState?.(),
        buffer: Boolean(player?.getPlayerStateObject?.()?.isBuffering),
      };
    };

    const isStalled = (buffer: boolean, stats: Record<string, any> | undefined, queue: string[]) =>
      buffer && stats?.buffer_health_seconds === '0.00 s' && stats?.resolution === '0x0' && queue.length > 0;

    const markStallDetected = () => {
      if (!state.enabled || !state.youtube) return;
      const { player, response, stats, buffer } = readPlayerState();
      if (!needsReload && player && isStalled(buffer, stats, fallbackQueue)) {
        if (response?.playbackTracking?.videostatsPlaybackUrl?.baseUrl?.includes?.('reloadxhr')) {
          fallbackQueue = fallbackQueue.slice(1);
        }
        needsReload = true;
        queueMicrotask(runAntiDelayCheck);
      }
    };

    const runAntiDelayCheck = () => {
      if (!state.enabled || !state.youtube) return;
      const isPremium =
        (window as unknown as Record<string, any>).ytInitialData?.topbar?.desktopTopbarRenderer?.logo
          ?.topbarLogoRenderer?.iconImage?.iconType === 'YOUTUBE_PREMIUM_LOGO' ||
        document.getElementById('masthead')?.getAttribute('logo-type') === 'YOUTUBE_PREMIUM_LOGO';
      if (isPremium) return;

      const { player, response, stats, progress, buffer } = readPlayerState();
      if (!player || (!location.href.includes('/watch?') && !location.href.includes('/embed/'))) {
        fallbackQueue = [...defaultFallbacks];
        return;
      }

      const hasPlayableVideo =
        (progress && progress.duration > 0 && (progress.loaded < progress.duration || progress.duration - progress.current > 1)) ||
        Boolean(response?.videoDetails?.isLive);
      if (!hasPlayableVideo) return;

      if (stats?.debug_info?.startsWith?.('SSAP, AD')) {
        if (progress && progress.duration > 0) {
          player.seekTo?.(progress.duration);
          notifyBlocked();
        }
        return;
      }

      if (!stats) return;
      const params = new URLSearchParams(location.search);
      const videoId = response?.videoDetails?.videoId;
      const startSec = response?.playerConfig?.playbackStartConfig?.startSeconds || parseInt(params.get('t') || '0', 10) || 0;
      const errorScreen = response?.playabilityStatus?.errorScreen;
      const errBlob = JSON.stringify(
        errorScreen?.playerErrorMessageRenderer?.subreason?.runs ||
          errorScreen?.playerInterstitialRenderer?.content?.interstitialViewModel?.description?.commandRuns ||
          '',
      );

      if (
        response?.playabilityStatus?.status === 'UNPLAYABLE' &&
        !errorScreen?.playerErrorMessageRenderer?.playerCaptchaViewModel &&
        errBlob.includes('WEB_PAGE_TYPE_UNKNOWN') &&
        errBlob.includes('https://support.google.com/youtube/answer/3037019') &&
        videoId
      ) {
        fallbackQueue = fallbackQueue.slice(1);
        setUaTag(fallbackQueue[0] ?? '');
        needsReload = false;
        player.loadVideoById?.(videoId, startSec);
        notifyBlocked();
      } else if (fallbackQueue.length === 0) {
        needsReload = false;
        setUaTag('');
      } else if (isStalled(buffer, stats, fallbackQueue) && needsReload && videoId) {
        setUaTag(fallbackQueue[0] ?? '');
        needsReload = false;
        player.loadVideoById?.(videoId, startSec);
        notifyBlocked();
      } else if (
        !needsReload &&
        progress &&
        progress.current - startSec > 0.1 &&
        progress.current - startSec < 5 &&
        location.href.includes('&list=') &&
        player.getPlaylistId?.() === null
      ) {
        const mgr = document.querySelector('yt-playlist-manager') as (HTMLElement & Record<string, any>) | null;
        const plData = mgr?.getPlaylistData?.();
        if (mgr && plData) {
          mgr.setPlaylistData?.(plData);
          mgr.setPlayerPlaybackControlData?.({ playlistPanelRenderer: plData });
        }
      }
    };

    // Detect YouTube's snackbar interruption prompt & SABR Uint8Array(104|105) throttle signal
    const origMapHas = Map.prototype.has;
    Map.prototype.has = new Proxy(origMapHas, {
      apply(target, thisArg, argArray) {
        if (argArray?.[0] === 'onSnackbarMessage' && !needsReload) {
          markStallDetected();
        }
        return Reflect.apply(target, thisArg, argArray);
      },
    });

    const origArrayPush = Array.prototype.push;
    Array.prototype.push = new Proxy(origArrayPush, {
      apply(target, thisArg, argArray) {
        const item = argArray?.[0];
        if (
          item &&
          typeof item === 'object' &&
          item.constructor?.name === 'Uint8Array' &&
          item.buffer?.byteLength === item.length &&
          (item.length === 104 || item.length === 105)
        ) {
          markStallDetected();
        }
        return Reflect.apply(target, thisArg, argArray);
      },
    });

    // Inject fallback client hints into outbound /player JSON.stringify payloads when retrying a throttled stream
    const origJsonStringify = JSON.stringify;
    const UA_TAG_RE = /adunit|channel|inline|yahi|oaeb|eafg|yaf4/;
    const UA_STRIP_RE = /; (adunit|channel|inline|yahi|oaeb|eafg|yaf4)\b/g;
    JSON.stringify = function (this: unknown, value: unknown, replacer?: any, space?: string | number) {
      if (state.enabled && state.youtube && value && typeof value === 'object') {
        const rec = value as Record<string, any>;
        const ua: string | undefined = rec.context?.client?.userAgent;
        if (typeof ua === 'string' && UA_TAG_RE.test(ua)) {
          if (rec.createCommentParams) {
            rec.context.client.userAgent = ua.replace(UA_STRIP_RE, '');
          } else if (rec.attestationRequest) {
            if (ua.includes('channel') && rec.context?.client?.clientName === 'WEB') {
              rec.context.client.clientScreen = 'CHANNEL';
            }
            if (ua.includes('yahi')) {
              rec.params = 'YAHI';
            }
            if (ua.includes('inline') && rec.playbackContext?.contentPlaybackContext) {
              rec.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd = true;
            }
            if (ua.includes('oaeb')) {
              rec.params = 'oAEBogYBLg';
            }
            if (typeof rec.playbackContext?.contentPlaybackContext?.referer === 'string') {
              rec.playbackContext.contentPlaybackContext.referer =
                rec.playbackContext.contentPlaybackContext.referer.replace(/(?:#reloadxhr)?$/, '#reloadxhr');
            }
          } else if (rec.serializedThirdPartyEmbedConfig) {
            if (ua.includes('channel') && rec.context?.client?.clientName === 'WEB_EMBEDDED_PLAYER') {
              rec.context.client.clientScreen = 'CHANNEL';
            }
            if (ua.includes('eafg')) {
              rec.params = 'eAFgAQ';
            }
          }
        }
      }
      return origJsonStringify.call(this, value, replacer, space);
    } as typeof JSON.stringify;

    const AD_KEYS = [
      'adPlacements',
      'playerAds',
      'adSlots',
      'adBreakHeartbeatParams',
      'adBreakParams',
      'instreamAdBreak',
    ];

    const stripPlayerObj = (rec: Record<string, unknown>) => {
      for (const key of AD_KEYS) {
        if (key in rec) {
          if (Array.isArray(rec[key]) && (rec[key] as unknown[]).length > 0) notifyBlocked();
          delete rec[key];
        }
      }
      const aux = rec.auxiliaryUi as Record<string, unknown> | undefined;
      const msgRenderers = aux?.messageRenderers as Record<string, unknown> | undefined;
      if (msgRenderers && 'enforcementMessageViewModel' in msgRenderers) {
        delete msgRenderers.enforcementMessageViewModel;
        notifyBlocked();
      }
    };

    const sanitizeYouTubePayload = (obj: unknown): unknown => {
      if (!obj || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) {
        for (const item of obj) {
          if (item && typeof item === 'object') {
            sanitizeYouTubePayload(item);
          }
        }
        return obj;
      }
      const rec = obj as Record<string, unknown>;
      stripPlayerObj(rec);
      if (rec.playerResponse && typeof rec.playerResponse === 'object') {
        stripPlayerObj(rec.playerResponse as Record<string, unknown>);
      }
      const endpoint = rec.endpoint as Record<string, unknown> | undefined;
      const watchEndpoint = endpoint?.watchEndpoint as Record<string, unknown> | undefined;
      const prefetch = watchEndpoint?.unserializedPrefetchData as Record<string, unknown> | undefined;
      if (prefetch?.playerResponse && typeof prefetch.playerResponse === 'object') {
        stripPlayerObj(prefetch.playerResponse as Record<string, unknown>);
      }
      const openPopup = rec.openPopupConfig as Record<string, unknown> | undefined;
      const supported = openPopup?.supportedPopups as Record<string, unknown> | undefined;
      if (supported && 'adBlockMessageViewModel' in supported) {
        supported.adBlockMessageViewModel = false;
      }
      return obj;
    };

    const YT_PLAYER_ENDPOINT_RE = /\/youtubei\/v1\/(player|get_watch|resolve_url)|\/(playlist|watch)\?/;
    const stripAdKeysInText = (text: string): string =>
      text
        .replace(/"adPlacements"/g, '"no_ads_p"')
        .replace(/"adSlots"/g, '"no_ads_s"')
        .replace(/"playerAds"/g, '"no_ads_pa"');

    // Hook JSON.parse (fast O(1) key check; avoid walking huge ytInitialData trees)
    const origJsonParse = JSON.parse;
    JSON.parse = function (text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown) {
      const parsed = origJsonParse.call(this, text, reviver);
      if (
        state.enabled &&
        state.youtube &&
        parsed &&
        typeof parsed === 'object' &&
        ('adPlacements' in parsed ||
          'playerAds' in parsed ||
          'adSlots' in parsed ||
          'playerResponse' in parsed ||
          'endpoint' in parsed ||
          'auxiliaryUi' in parsed ||
          'openPopupConfig' in parsed)
      ) {
        try {
          return sanitizeYouTubePayload(parsed);
        } catch {
          return parsed;
        }
      }
      return parsed;
    };

    // Hook Response.prototype.json AND Response.prototype.text on player/get_watch/resolve_url
    const origRespJson = Response.prototype.json;
    Response.prototype.json = async function () {
      const data = await origRespJson.call(this);
      if (state.enabled && state.youtube && this.url && YT_PLAYER_ENDPOINT_RE.test(this.url)) {
        try {
          return sanitizeYouTubePayload(data);
        } catch {
          return data;
        }
      }
      return data;
    };

    const origRespText = Response.prototype.text;
    Response.prototype.text = async function () {
      const text = await origRespText.call(this);
      if (state.enabled && state.youtube && this.url && YT_PLAYER_ENDPOINT_RE.test(this.url)) {
        return stripAdKeysInText(text);
      }
      return text;
    };

    // Hook XHR on player/get_watch/watch/playlist (both JSON and text responseText)
    const trackedXhrs = new WeakSet<XMLHttpRequest>();
    const origXhrOpen = XMLHttpRequest.prototype.open;
    XMLHttpRequest.prototype.open = function (
      method: string,
      url: string | URL,
      async?: boolean,
      user?: string | null,
      password?: string | null,
    ) {
      const urlStr = String(url);
      if (state.enabled && state.youtube && YT_PLAYER_ENDPOINT_RE.test(urlStr)) {
        trackedXhrs.add(this);
        this.addEventListener('readystatechange', () => {
          if (this.readyState === 4 && this.responseType === 'json' && this.response && typeof this.response === 'object') {
            try {
              sanitizeYouTubePayload(this.response);
            } catch {
              // ignore
            }
          }
        });
      }
      return origXhrOpen.call(this, method, url, async ?? true, user ?? null, password ?? null);
    };

    const xhrTextDesc = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText');
    if (xhrTextDesc?.get) {
      Object.defineProperty(XMLHttpRequest.prototype, 'responseText', {
        configurable: true,
        get() {
          const text = xhrTextDesc.get!.call(this);
          if (state.enabled && state.youtube && trackedXhrs.has(this) && typeof text === 'string') {
            return stripAdKeysInText(text);
          }
          return text;
        },
      });
    }

    // Prevent YouTube hidden-iframe bypass (youtube grabs clean iframe.contentWindow.JSON / fetch / Response / XHR)
    const patchRealm = (win: Window | null | undefined) => {
      if (!win || win === window) return;
      try {
        const w = win as unknown as {
          JSON?: typeof window.JSON;
          fetch?: typeof window.fetch;
          Response?: typeof window.Response;
          XMLHttpRequest?: typeof window.XMLHttpRequest;
          __nyxPatched?: boolean;
        };
        if (w.__nyxPatched) return;
        w.__nyxPatched = true;
        if (w.JSON) {
          w.JSON.parse = JSON.parse;
          w.JSON.stringify = JSON.stringify;
        }
        if (w.fetch) {
          w.fetch = window.fetch;
        }
        if (w.Response?.prototype) {
          w.Response.prototype.json = Response.prototype.json;
          w.Response.prototype.text = Response.prototype.text;
        }
        if (w.XMLHttpRequest?.prototype) {
          w.XMLHttpRequest.prototype.open = XMLHttpRequest.prototype.open;
        }
      } catch {
        // Cross-origin iframe; ignore safely
      }
    };

    const origAppendChild = Node.prototype.appendChild;
    Node.prototype.appendChild = function <T extends Node>(node: T): T {
      const res = origAppendChild.call(this, node) as T;
      if (node && (node as unknown as HTMLElement).tagName === 'IFRAME') {
        patchRealm((node as unknown as HTMLIFrameElement).contentWindow);
      }
      return res;
    };

    const origInsertBefore = Node.prototype.insertBefore;
    Node.prototype.insertBefore = function <T extends Node>(node: T, child: Node | null): T {
      const res = origInsertBefore.call(this, node, child) as T;
      if (node && (node as unknown as HTMLElement).tagName === 'IFRAME') {
        patchRealm((node as unknown as HTMLIFrameElement).contentWindow);
      }
      return res;
    };

    // Trap ytInitialPlayerResponse before player boots
    const trapGlobal = (propName: string) => {
      let internalVal = (window as unknown as Record<string, unknown>)[propName];
      if (internalVal && state.enabled && state.youtube) {
        internalVal = sanitizeYouTubePayload(internalVal);
      }
      try {
        Object.defineProperty(window, propName, {
          configurable: true,
          get: () => internalVal,
          set: (val) => {
            internalVal = state.enabled && state.youtube ? sanitizeYouTubePayload(val) : val;
          },
        });
      } catch {
        // Ignore if already non-configurable
      }
    };
    trapGlobal('ytInitialPlayerResponse');

    // Fallback Video Ad Skipper + Enforcement Popup Killer
    let savedMuted: boolean | null = null;
    let savedRate: number | null = null;
    let adSkipCooldown = 0;

    const restoreYtVideoState = (video: HTMLVideoElement | null) => {
      if (video && (savedMuted !== null || savedRate !== null)) {
        try {
          if (savedMuted !== null) video.muted = savedMuted;
          if (savedRate !== null) video.playbackRate = savedRate;
        } catch {
          // Ignore restore errors
        }
        savedMuted = null;
        savedRate = null;
      }
    };

    const handleYouTubeDom = () => {
      const video = document.querySelector<HTMLVideoElement>('video.html5-main-video');
      if (!state.enabled || !state.youtube) {
        restoreYtVideoState(video);
        return;
      }

      const player = document.getElementById('movie_player');

      const skipBtn = document.querySelector<HTMLElement>(
        '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button, button[id^="skip-button"]',
      );
      if (skipBtn) {
        skipBtn.click();
        notifyBlocked();
      }

      const adPlaying = Boolean(
        player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')),
      );

      if (adPlaying && video) {
        if (savedMuted === null) savedMuted = video.muted;
        if (savedRate === null) savedRate = video.playbackRate;
        video.muted = true;
        try {
          if (Number.isFinite(video.duration) && video.duration > 0.5) {
            const targetTime = Math.max(0, video.duration - 0.1);
            if (video.currentTime < targetTime) {
              video.currentTime = targetTime;
            }
          }
          video.playbackRate = 16;
        } catch {
          // Ignore playbackRate/seek errors on transitional streams
        }
        const now = Date.now();
        if (now - adSkipCooldown > 1000) {
          adSkipCooldown = now;
          notifyBlocked();
        }
      } else if (!adPlaying && video && (savedMuted !== null || savedRate !== null)) {
        try {
          if (savedMuted !== null) video.muted = savedMuted;
          if (savedRate !== null) video.playbackRate = savedRate;
        } catch {
          // Ignore restore errors
        }
        savedMuted = null;
        savedRate = null;
      }

      // Dismiss anti-adblock popup and resume playback
      const enforcement = document.querySelector('ytd-enforcement-message-view-model');
      if (enforcement) {
        const dialog = enforcement.closest('tp-yt-paper-dialog') as HTMLElement | null;
        if (dialog) dialog.remove();
        else enforcement.remove();
        if (video && video.paused) {
          video.play().catch(() => {});
        }
        notifyBlocked();
      }
    };

    let observedPlayer: HTMLElement | null = null;
    let playerObserver: MutationObserver | null = null;

    const attachPlayerObserver = () => {
      const player = document.getElementById('movie_player');
      if (player && player !== observedPlayer) {
        playerObserver?.disconnect();
        observedPlayer = player;
        playerObserver = new MutationObserver(() => handleYouTubeDom());
        playerObserver.observe(player, { attributes: true, attributeFilter: ['class'] });
      }
      handleYouTubeDom();
      runAntiDelayCheck();
    };

    window.addEventListener('yt-navigate-finish', attachPlayerObserver);
    document.addEventListener('play', handleYouTubeDom, true);
    document.addEventListener('loadedmetadata', handleYouTubeDom, true);
    window.setInterval(attachPlayerObserver, 350);
  }

  // ============================================================================
  // 3. SPOTIFY WEB SHIELD (open.spotify.com)
  // ============================================================================
  if (isSpotify) {
    const SPOTIFY_AD_PATH_RE = /\/(ad-logic|ads|gabo-receiver-service)\//i;

    const origFetch = window.fetch.bind(window);
    window.fetch = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      if (state.enabled && state.spotify) {
        const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
        if (SPOTIFY_AD_PATH_RE.test(url)) {
          notifyBlocked();
          return new Response(JSON.stringify({}), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
      }
      return origFetch(input, init);
    };

    // Track created Audio / Media elements to silence & fast-forward audio ads if stitched
    const mediaElements = new Set<HTMLMediaElement>();
    const origCreateElement = document.createElement.bind(document);
    document.createElement = function (tagName: string, options?: ElementCreationOptions): HTMLElement {
      const el = origCreateElement(tagName, options);
      if (tagName.toLowerCase() === 'audio' || tagName.toLowerCase() === 'video') {
        mediaElements.add(el as HTMLMediaElement);
      }
      return el;
    };

    let spotifySavedMuted: boolean | null = null;
    let spotifySavedVolume: number | null = null;

    const checkSpotifyAdState = () => {
      const domMedia = Array.from(document.querySelectorAll<HTMLMediaElement>('audio, video'));
      for (const m of domMedia) mediaElements.add(m);

      if (!state.enabled || !state.spotify) {
        if (spotifySavedMuted !== null || spotifySavedVolume !== null) {
          for (const media of mediaElements) {
            if (spotifySavedMuted !== null) media.muted = spotifySavedMuted;
            if (spotifySavedVolume !== null) media.volume = spotifySavedVolume;
          }
          spotifySavedMuted = null;
          spotifySavedVolume = null;
        }
        return;
      }

      const isAdByTitle = /\bAdvertisement\b|\bIklan\b/i.test(document.title);
      const isAdByDom = Boolean(
        document.querySelector('[data-testid="context-item-info-ad"], [aria-label*="Advertisement"]'),
      );
      const isAdByMediaSession = Boolean(
        navigator.mediaSession?.metadata?.title &&
          /^(Advertisement|Spotify)$/i.test(navigator.mediaSession.metadata.title.trim()),
      );

      const adActive = isAdByTitle || isAdByDom || isAdByMediaSession;

      let restoredAny = false;
      for (const media of mediaElements) {
        if (adActive) {
          if (spotifySavedMuted === null) spotifySavedMuted = media.muted;
          if (spotifySavedVolume === null) spotifySavedVolume = media.volume;
          media.muted = true;
          media.volume = 0;
          if (Number.isFinite(media.duration) && media.duration > 1 && media.duration <= 60) {
            if (media.currentTime < media.duration - 0.25) {
              try {
                media.currentTime = media.duration - 0.1;
              } catch {
                // Seek might be guarded by Spotify EME
              }
            }
          }
        } else if (spotifySavedMuted !== null || spotifySavedVolume !== null) {
          if (spotifySavedMuted !== null) media.muted = spotifySavedMuted;
          if (spotifySavedVolume !== null) media.volume = spotifySavedVolume;
          restoredAny = true;
        }
      }
      if (restoredAny) {
        spotifySavedMuted = null;
        spotifySavedVolume = null;
      }
    };

    window.setInterval(checkSpotifyAdState, 300);
  }
})();
