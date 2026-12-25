import { syncAllRules, syncSiteAllowRules, syncStaticRulesets, withConfigLock } from '../core/dnr-manager';
import { updateSubscriptions } from '../core/list-updater';
import {
  getConfig,
  getConfiguredSiteMode,
  getParentEffectiveMode,
  getSubscriptionText,
  normalizeHost,
  resolveSiteMode,
  saveConfig,
} from '../shared/storage';
import { MatchedRuleLogEntry, RuntimeMessage, SiteMode } from '../shared/types';

const ALARM_NAME = 'nyx_auto_update';
const PAUSE_ALARM_NAME = 'nyx_temp_resume';
const MAX_LOGS = 400;
const VALID_MODES = new Set<SiteMode>(['strict', 'balanced', 'off']);
const ALLOWED_SHIELDS = new Set(['youtube', 'spotify', 'judol', 'popunder', 'cosmetic']);

let nextScriptLogId = 1;

function pushRuleLog(entry: MatchedRuleLogEntry): void {
  ruleLogs.unshift(entry);
  if (ruleLogs.length > MAX_LOGS) {
    ruleLogs.length = MAX_LOGS;
  }
}

async function resumeFromPause(): Promise<void> {
  await chrome.alarms.clear(PAUSE_ALARM_NAME);
  await withConfigLock(async () => {
    const config = await getConfig();
    if (config.enabled && !config.pauseUntil) return;
    config.enabled = true;
    delete config.pauseUntil;
    await saveConfig(config);
    await syncAllRules(config);
    await refreshDynamicAllowRuleIds();
  });
}

async function startPickerOnTab(tabId: number, mode: 'pick' | 'zap'): Promise<void> {
  await chrome.tabs.sendMessage(tabId, {
    type: 'LAUNCH_PICKER',
    mode,
  });
}

const tabBlockedCounts = new Map<number, number>();
const ruleLogs: MatchedRuleLogEntry[] = [];
const dynamicAllowRuleIds = new Set<number>();
let pendingTotalIncrement = 0;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

async function refreshDynamicAllowRuleIds(): Promise<void> {
  const rules = await chrome.declarativeNetRequest.getDynamicRules();
  dynamicAllowRuleIds.clear();
  for (const r of rules) {
    if (r.action.type === 'allow' || r.action.type === 'allowAllRequests') {
      dynamicAllowRuleIds.add(r.id);
    }
  }
}

function scheduleTotalFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (pendingTotalIncrement <= 0) return;
    const inc = pendingTotalIncrement;
    pendingTotalIncrement = 0;
    withConfigLock(async () => {
      const config = await getConfig();
      config.totalBlocked += inc;
      await saveConfig(config);
    }).catch(() => {});
  }, 1500);
}

function incrementTabCount(tabId: number, amount = 1): void {
  if (tabId >= 0) {
    const next = (tabBlockedCounts.get(tabId) ?? 0) + amount;
    tabBlockedCounts.set(tabId, next);
    const badge = next > 999 ? '999+' : String(next);
    chrome.action.setBadgeText({ tabId, text: badge }).catch(() => {});
    chrome.action.setBadgeBackgroundColor({ tabId, color: '#f0544f' }).catch(() => {});
    chrome.action.setBadgeTextColor?.({ tabId, color: '#0f1114' }).catch(() => {});
  }
  pendingTotalIncrement += amount;
  scheduleTotalFlush();
}

async function ensureAlarm(): Promise<void> {
  const config = await getConfig();
  const periodInMinutes = Math.max(60, config.autoUpdateHours * 60);
  await chrome.alarms.clear(ALARM_NAME);
  chrome.alarms.create(ALARM_NAME, { periodInMinutes });
}

async function bootstrap(): Promise<void> {
  await withConfigLock(async () => {
    await syncAllRules();
    await refreshDynamicAllowRuleIds();
  });
  await ensureAlarm();

  const config = await getConfig();
  let needsWarmFetch = false;
  for (const sub of config.subscriptions) {
    if (!sub.enabled) continue;
    const existing = await getSubscriptionText(sub.id);
    if (!existing) {
      needsWarmFetch = true;
      break;
    }
  }
  if (needsWarmFetch) {
    updateSubscriptions()
      .then(() => refreshDynamicAllowRuleIds())
      .catch((err) => console.log('[NyxBlock] Initial list fetch skipped:', err));
  }
}

chrome.runtime.onInstalled.addListener(() => {
  bootstrap().catch((err) => console.error('[NyxBlock] Install bootstrap error:', err));
});

chrome.runtime.onStartup.addListener(() => {
  withConfigLock(async () => {
    const config = await getConfig();
    if (config.pauseUntil && config.pauseUntil <= Date.now()) {
      config.enabled = true;
      delete config.pauseUntil;
      await saveConfig(config);
    }
    await syncAllRules(config);
    await refreshDynamicAllowRuleIds();
  }).catch((err) => console.error('[NyxBlock] Startup sync error:', err));
  ensureAlarm().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    updateSubscriptions()
      .then(() => refreshDynamicAllowRuleIds())
      .catch((err) => console.log('[NyxBlock] Auto-update skipped:', err));
  } else if (alarm.name === PAUSE_ALARM_NAME) {
    resumeFromPause().catch((err) => console.error('[NyxBlock] Resume error:', err));
  }
});

chrome.commands?.onCommand.addListener((command) => {
  if (command !== 'launch-picker' && command !== 'launch-zapper') return;
  const mode = command === 'launch-picker' ? 'pick' : 'zap';
  chrome.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      if (tab?.id !== undefined && tab.id >= 0) {
        return startPickerOnTab(tab.id, mode);
      }
    })
    .catch(() => {});
});

if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    const entry: MatchedRuleLogEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
      tabId: info.request.tabId,
      url: info.request.url,
      initiator: info.request.initiator,
      type: info.request.type,
      ruleId: info.rule.ruleId,
      rulesetId: info.rule.rulesetId,
    };

    pushRuleLog(entry);

    const isAllowRule = info.rule.rulesetId === '_dynamic' && dynamicAllowRuleIds.has(info.rule.ruleId);
    if (!isAllowRule) {
      incrementTabCount(info.request.tabId, 1);
    }
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  tabBlockedCounts.delete(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status === 'loading' && changeInfo.url) {
    tabBlockedCounts.set(tabId, 0);
    chrome.action.setBadgeText({ tabId, text: '' }).catch(() => {});
  }
});

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case 'GET_STATUS': {
        const config = await getConfig();
        const tabId = message.tabId ?? sender.tab?.id ?? -1;
        const hostname = message.hostname ? normalizeHost(message.hostname) : '';
        const siteMode = hostname ? resolveSiteMode(config, hostname) : config.enabled ? config.defaultMode : 'off';
        const configuredSiteMode = hostname ? getConfiguredSiteMode(config, hostname) : config.defaultMode;
        const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
        sendResponse({
          config,
          tabId,
          tabBlocked: tabBlockedCounts.get(tabId) ?? 0,
          siteMode,
          configuredSiteMode,
          dynamicRuleCount: dynamicRules.length,
        });
        return;
      }

      case 'SET_GLOBAL_ENABLED': {
        const sync = await withConfigLock(async () => {
          const config = await getConfig();
          config.enabled = Boolean(message.enabled);
          if (config.enabled) {
            delete config.pauseUntil;
            await chrome.alarms.clear(PAUSE_ALARM_NAME);
          }
          await saveConfig(config);
          const res = await syncAllRules(config);
          await refreshDynamicAllowRuleIds();
          return res;
        });
        sendResponse({ ok: true, sync });
        return;
      }

      case 'PAUSE_TEMP': {
        const minutes = Math.max(1, Math.min(120, Math.round(message.minutes ?? 10)));
        const pauseUntil = Date.now() + minutes * 60_000;
        const sync = await withConfigLock(async () => {
          const config = await getConfig();
          config.enabled = false;
          config.pauseUntil = pauseUntil;
          await saveConfig(config);
          await chrome.alarms.clear(PAUSE_ALARM_NAME);
          chrome.alarms.create(PAUSE_ALARM_NAME, { when: pauseUntil });
          const res = await syncAllRules(config);
          await refreshDynamicAllowRuleIds();
          return res;
        });
        sendResponse({ ok: true, pauseUntil, sync });
        return;
      }

      case 'RESET_SITE_MODE': {
        await withConfigLock(async () => {
          const config = await getConfig();
          if (message.hostname) {
            const clean = normalizeHost(message.hostname);
            delete config.siteModes[clean];
          } else {
            config.siteModes = {};
          }
          await saveConfig(config);
          if (config.enabled) {
            await syncSiteAllowRules(config);
            await refreshDynamicAllowRuleIds();
          }
        });
        sendResponse({ ok: true });
        return;
      }

      case 'SET_SITE_MODE': {
        if (!VALID_MODES.has(message.mode)) {
          sendResponse({ ok: false, error: 'Mode situs tidak valid.' });
          return;
        }
        const clean = normalizeHost(message.hostname);
        if (!clean) {
          sendResponse({ ok: false, error: 'Hostname tab tidak valid.' });
          return;
        }

        const result = await withConfigLock(async () => {
          const config = await getConfig();
          const prevMode = getConfiguredSiteMode(config, clean);
          const parentMode = getParentEffectiveMode(config, clean);

          if (message.mode === parentMode) {
            delete config.siteModes[clean];
          } else {
            config.siteModes[clean] = message.mode;
          }
          await saveConfig(config);

          if (config.enabled && (prevMode === 'off' || message.mode === 'off')) {
            await syncSiteAllowRules(config);
            await refreshDynamicAllowRuleIds();
          }

          return {
            siteMode: resolveSiteMode(config, clean),
            configuredSiteMode: getConfiguredSiteMode(config, clean),
          };
        });

        sendResponse({ ok: true, ...result });
        return;
      }

      case 'SET_SHIELD': {
        if (!ALLOWED_SHIELDS.has(message.shield)) {
          sendResponse({ ok: false, error: 'Shield tidak dikenal.' });
          return;
        }

        const enabled = await withConfigLock(async () => {
          const config = await getConfig();
          const nextState = typeof message.enabled === 'boolean' ? message.enabled : !config.shields[message.shield];
          config.shields[message.shield] = nextState;
          if (message.shield === 'youtube') config.staticRulesets.youtube = nextState;
          if (message.shield === 'spotify') config.staticRulesets.spotify = nextState;
          if (message.shield === 'judol') config.staticRulesets.id_judol = nextState;
          await saveConfig(config);
          await syncStaticRulesets(config);
          return nextState;
        });

        sendResponse({ ok: true, enabled });
        return;
      }

      case 'ADD_CUSTOM_RULE': {
        await withConfigLock(async () => {
          const config = await getConfig();
          const rule = message.rule.trim();
          if (rule && !config.customRules.includes(rule)) {
            config.customRules.push(rule);
            await saveConfig(config);
            await syncAllRules(config);
            await refreshDynamicAllowRuleIds();
          }
        });
        sendResponse({ ok: true });
        return;
      }

      case 'REMOVE_CUSTOM_RULE': {
        await withConfigLock(async () => {
          const config = await getConfig();
          config.customRules = config.customRules.filter((r) => r !== message.rule);
          await saveConfig(config);
          await syncAllRules(config);
          await refreshDynamicAllowRuleIds();
        });
        sendResponse({ ok: true });
        return;
      }

      case 'SYNC_RULES': {
        const sync = await withConfigLock(async () => {
          const res = await syncAllRules();
          await refreshDynamicAllowRuleIds();
          return res;
        });
        sendResponse({ ok: true, sync });
        return;
      }

      case 'UPDATE_SUBSCRIPTIONS': {
        const result = await updateSubscriptions(message.subscriptionId);
        await refreshDynamicAllowRuleIds();
        sendResponse({ ok: true, result });
        return;
      }

      case 'START_PICKER': {
        try {
          await startPickerOnTab(message.tabId, message.mode);
          sendResponse({ ok: true });
        } catch {
          sendResponse({ ok: false, error: 'Tab tidak mendukung content script' });
        }
        return;
      }

      case 'GET_LOGS': {
        const filtered =
          typeof message.tabId === 'number' && message.tabId >= 0
            ? ruleLogs.filter((l) => l.tabId === message.tabId)
            : ruleLogs;
        sendResponse({ logs: filtered });
        return;
      }

      case 'CLEAR_LOGS': {
        ruleLogs.length = 0;
        sendResponse({ ok: true });
        return;
      }

      case 'REPORT_SCRIPT_BLOCK': {
        const tabId = sender.tab?.id ?? -1;
        const count = message.count ?? 1;
        incrementTabCount(tabId, count);
        const loggedUrl = message.url || sender.tab?.url;
        if (loggedUrl) {
          pushRuleLog({
            id: `script-${Date.now()}-${nextScriptLogId++}`,
            timestamp: Date.now(),
            tabId,
            url: loggedUrl,
            initiator: sender.tab?.url,
            type: message.detailType || 'shield',
            ruleId: 0,
            rulesetId: message.source || 'main-shield',
          });
        }
        sendResponse({ ok: true });
        return;
      }

      default: {
        sendResponse({ ok: false, error: 'Perintah tidak dikenal.' });
        return;
      }
    }
  })().catch((err) => {
    console.error('[NyxBlock] Message error:', err);
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });
  return true;
});
