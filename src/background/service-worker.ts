import { syncAllRules } from '../core/dnr-manager';
import { updateSubscriptions } from '../core/list-updater';
import {
  getConfig,
  getSubscriptionText,
  normalizeHost,
  resolveSiteMode,
  saveConfig,
} from '../shared/storage';
import { MatchedRuleLogEntry, RuntimeMessage } from '../shared/types';

const ALARM_NAME = 'nyx_auto_update';
const MAX_LOGS = 400;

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
  flushTimer = setTimeout(async () => {
    flushTimer = null;
    if (pendingTotalIncrement <= 0) return;
    const inc = pendingTotalIncrement;
    pendingTotalIncrement = 0;
    const config = await getConfig();
    config.totalBlocked += inc;
    await saveConfig(config);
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
  await syncAllRules();
  await refreshDynamicAllowRuleIds();
  await ensureAlarm();

  // Warm-fetch enabled subscriptions if not yet cached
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
    updateSubscriptions().catch((err) => console.log('[NyxBlock] Initial list fetch skipped:', err));
  }
}

chrome.runtime.onInstalled.addListener(() => {
  bootstrap().catch((err) => console.error('[NyxBlock] Install bootstrap error:', err));
});

chrome.runtime.onStartup.addListener(() => {
  syncAllRules()
    .then(() => refreshDynamicAllowRuleIds())
    .catch((err) => console.error('[NyxBlock] Startup sync error:', err));
  ensureAlarm().catch(() => {});
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === ALARM_NAME) {
    updateSubscriptions().catch((err) => console.log('[NyxBlock] Auto-update skipped:', err));
  }
});

// Exclusive to unpacked / Developer Mode extensions: real-time matched rule telemetry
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

    ruleLogs.unshift(entry);
    if (ruleLogs.length > MAX_LOGS) {
      ruleLogs.length = MAX_LOGS;
    }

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
        const siteMode = hostname ? resolveSiteMode(config, hostname) : config.defaultMode;
        const dynamicRules = await chrome.declarativeNetRequest.getDynamicRules();
        sendResponse({
          config,
          tabId,
          tabBlocked: tabBlockedCounts.get(tabId) ?? 0,
          siteMode,
          dynamicRuleCount: dynamicRules.length,
        });
        return;
      }

      case 'SET_GLOBAL_ENABLED': {
        const config = await getConfig();
        config.enabled = message.enabled;
        await saveConfig(config);
        const sync = await syncAllRules(config);
        await refreshDynamicAllowRuleIds();
        sendResponse({ ok: true, sync });
        return;
      }

      case 'SET_SITE_MODE': {
        const config = await getConfig();
        const clean = normalizeHost(message.hostname);
        if (clean) {
          if (message.mode === config.defaultMode) {
            delete config.siteModes[clean];
          } else {
            config.siteModes[clean] = message.mode;
          }
          await saveConfig(config);
          await syncAllRules(config);
          await refreshDynamicAllowRuleIds();
        }
        sendResponse({ ok: true });
        return;
      }

      case 'ADD_CUSTOM_RULE': {
        const config = await getConfig();
        const rule = message.rule.trim();
        if (rule && !config.customRules.includes(rule)) {
          config.customRules.push(rule);
          await saveConfig(config);
          await syncAllRules(config);
          await refreshDynamicAllowRuleIds();
        }
        sendResponse({ ok: true });
        return;
      }

      case 'REMOVE_CUSTOM_RULE': {
        const config = await getConfig();
        config.customRules = config.customRules.filter((r) => r !== message.rule);
        await saveConfig(config);
        await syncAllRules(config);
        await refreshDynamicAllowRuleIds();
        sendResponse({ ok: true });
        return;
      }

      case 'SYNC_RULES': {
        const sync = await syncAllRules();
        await refreshDynamicAllowRuleIds();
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
          await chrome.tabs.sendMessage(message.tabId, {
            type: 'LAUNCH_PICKER',
            mode: message.mode,
          });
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
        incrementTabCount(tabId, message.count ?? 1);
        sendResponse({ ok: true });
        return;
      }
    }
  })().catch((err) => {
    console.error('[NyxBlock] Message error:', err);
    sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
  });
  return true;
});
