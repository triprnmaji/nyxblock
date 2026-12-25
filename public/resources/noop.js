(() => {
  const noop = () => {};
  if (typeof window !== 'undefined') {
    if (!window.adsbygoogle) {
      const ads = [];
      ads.loaded = true;
      ads.push = () => 0;
      window.adsbygoogle = ads;
    }
    const flushQueue = (q) => {
      if (!Array.isArray(q)) return;
      while (q.length > 0) {
        const fn = q.shift();
        try { if (typeof fn === 'function') fn(); } catch {}
      }
    };
    const existingCmd = Array.isArray(window.googletag?.cmd) ? window.googletag.cmd : [];
    const pubadsObj = {
      addEventListener: noop,
      removeEventListener: noop,
      enableSingleRequest: noop,
      collapseEmptyDivs: noop,
      setTargeting: () => pubadsObj,
      refresh: noop,
      getSlots: () => [],
    };
    const dummySlot = {
      addService: () => dummySlot,
      setTargeting: () => dummySlot,
      defineSizeMapping: () => dummySlot,
      setCollapseEmptyDiv: () => dummySlot,
      clearTargeting: () => dummySlot,
      getSlotElementId: () => '',
    };
    window.googletag = {
      apiReady: true,
      pubadsReady: true,
      cmd: { push: (fn) => { try { if (typeof fn === 'function') fn(); } catch {} } },
      pubads: () => pubadsObj,
      enableServices: noop,
      defineSlot: () => dummySlot,
      display: noop,
    };
    flushQueue(existingCmd);
    if (!window.apstag) {
      window.apstag = {
        init: noop,
        fetchBids: (_cfg, cb) => {
          try { if (typeof cb === 'function') cb([]); } catch {}
        },
        setDisplayBids: noop,
        targetingKeys: () => [],
      };
    }
    if (!window.google_ad_status) {
      window.google_ad_status = 1;
    }
    if (typeof window.canRunAds === 'undefined') {
      window.canRunAds = true;
    }
  }
})();
