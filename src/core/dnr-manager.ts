import { compileFilterLines } from './filter-parser';
import { getConfig, getSubscriptionText, normalizeHost } from '../shared/storage';
import { CompiledCosmeticRule, NyxConfig, StaticRulesetId } from '../shared/types';

const ALL_STATIC_RULESETS: StaticRulesetId[] = [
  'core_ads',
  'id_judol',
  'youtube',
  'spotify',
  'privacy_params',
];

const COSMETIC_CACHE_KEY = 'nyx_compiled_cosmetic';
const COSMETIC_DOMAIN_KEY = 'nyx_compiled_cosmetic_domain';
const DYNAMIC_RULE_STATS_KEY = 'nyx_dynamic_rule_stats';

const SITE_ALLOW_RULE_ID_START = 1;
const SITE_ALLOW_RULE_ID_MAX = 999;
const COMPILED_RULE_ID_START = 1000;
const MAX_COMPILED_NETWORK_RULES = 28000;
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

let configOpQueue: Promise<unknown> = Promise.resolve();

/**
 * Serializes all config read-modify-write and DNR operations to prevent concurrent race conditions.
 */
export function withConfigLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = configOpQueue.then(fn, fn);
  configOpQueue = next.catch(() => {});
  return next;
}

const SUBSCRIPTION_PRIORITY: Record<string, number> = {
  abpindo: 1,
  'peter-lowe': 2,
  'ublock-quick-fixes': 3,
  'ublock-filters': 4,
  'ublock-badware': 5,
  'ublock-privacy': 6,
  'ublock-annoyances': 7,
  easylist: 20,
  easyprivacy: 21,
  'hagezi-pro': 22,
};

export interface SyncResult {
  dynamicRuleCount: number;
  cosmeticRuleCount: number;
  skipped: number;
  networkCap: number;
  truncated: boolean;
}

function isDnrDomain(host: string): boolean {
  return (
    Boolean(host) &&
    !IPV4_RE.test(host) &&
    !host.includes(':') &&
    /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(host)
  );
}

function buildSiteAllowRules(config: NyxConfig): chrome.declarativeNetRequest.Rule[] {
  const rules: chrome.declarativeNetRequest.Rule[] = [];
  let nextId = SITE_ALLOW_RULE_ID_START;
  const entries = Object.entries(config.siteModes);

  for (const [rawHost, mode] of entries) {
    if (mode !== 'off') continue;
    if (nextId + 1 > SITE_ALLOW_RULE_ID_MAX) break;

    const host = normalizeHost(rawHost);
    if (!host) continue;

    if (isDnrDomain(host)) {
      const excludedSubdomains = entries
        .filter(([subHost, subMode]) => {
          if (subMode === 'off') return false;
          const normSub = normalizeHost(subHost);
          return normSub.endsWith(`.${host}`) && isDnrDomain(normSub);
        })
        .map(([subHost]) => normalizeHost(subHost));

      const allowAllCond: chrome.declarativeNetRequest.RuleCondition = {
        requestDomains: [host],
        resourceTypes: [
          'main_frame' as chrome.declarativeNetRequest.ResourceType,
          'sub_frame' as chrome.declarativeNetRequest.ResourceType,
        ],
      };
      const allowCond: chrome.declarativeNetRequest.RuleCondition = {
        initiatorDomains: [host],
      };
      if (excludedSubdomains.length > 0) {
        allowAllCond.excludedRequestDomains = excludedSubdomains;
        allowCond.excludedInitiatorDomains = excludedSubdomains;
      }

      rules.push({
        id: nextId++,
        priority: 10000,
        action: { type: 'allowAllRequests' as chrome.declarativeNetRequest.RuleActionType },
        condition: allowAllCond,
      });
      rules.push({
        id: nextId++,
        priority: 10000,
        action: { type: 'allow' as chrome.declarativeNetRequest.RuleActionType },
        condition: allowCond,
      });
    } else if (IPV4_RE.test(host)) {
      rules.push({
        id: nextId++,
        priority: 10000,
        action: { type: 'allowAllRequests' as chrome.declarativeNetRequest.RuleActionType },
        condition: {
          urlFilter: `||${host}`,
          resourceTypes: [
            'main_frame' as chrome.declarativeNetRequest.ResourceType,
            'sub_frame' as chrome.declarativeNetRequest.ResourceType,
          ],
        },
      });
      rules.push({
        id: nextId++,
        priority: 10000,
        action: { type: 'allow' as chrome.declarativeNetRequest.RuleActionType },
        condition: { urlFilter: `||${host}` },
      });
    }
  }
  return rules;
}

const regexSupportCache = new Map<string, boolean>();
async function filterSupportedDnrRules(
  rules: chrome.declarativeNetRequest.Rule[],
): Promise<chrome.declarativeNetRequest.Rule[]> {
  if (typeof chrome.declarativeNetRequest.isRegexSupported !== 'function') {
    return rules;
  }
  const regexRules = rules.filter((r) => Boolean(r.condition.regexFilter));
  if (regexRules.length === 0) return rules;

  const unsupportedIds = new Set<number>();
  const BATCH = 100;
  for (let i = 0; i < regexRules.length; i += BATCH) {
    const slice = regexRules.slice(i, i + BATCH);
    await Promise.all(
      slice.map(async (rule) => {
        const regex = rule.condition.regexFilter!;
        const isCaseSensitive = Boolean(rule.condition.isUrlFilterCaseSensitive);
        const cacheKey = `${isCaseSensitive ? '1' : '0'}:${regex}`;
        let supported = regexSupportCache.get(cacheKey);
        if (supported === undefined) {
          try {
            const res = await chrome.declarativeNetRequest.isRegexSupported({
              regex,
              isCaseSensitive,
            });
            supported = Boolean(res?.isSupported);
          } catch {
            supported = false;
          }
          if (regexSupportCache.size > 4000) regexSupportCache.clear();
          regexSupportCache.set(cacheKey, supported);
        }
        if (!supported) unsupportedIds.add(rule.id);
      }),
    );
  }

  if (unsupportedIds.size === 0) return rules;
  return rules.filter((r) => !unsupportedIds.has(r.id));
}

async function addRulesWithBinaryFallback(rules: chrome.declarativeNetRequest.Rule[]): Promise<number> {
  if (rules.length === 0) return 0;
  let applied = 0;

  async function applyChunk(chunk: chrome.declarativeNetRequest.Rule[]): Promise<void> {
    if (chunk.length === 0) return;
    try {
      await chrome.declarativeNetRequest.updateDynamicRules({ addRules: chunk });
      applied += chunk.length;
    } catch {
      if (chunk.length === 1) return;
      const mid = Math.floor(chunk.length / 2);
      await applyChunk(chunk.slice(0, mid));
      await applyChunk(chunk.slice(mid));
    }
  }

  const TOP_BATCH = 1000;
  for (let i = 0; i < rules.length; i += TOP_BATCH) {
    await applyChunk(rules.slice(i, i + TOP_BATCH));
  }
  return applied;
}

export async function syncStaticRulesets(explicitConfig?: NyxConfig): Promise<void> {
  const config = explicitConfig ?? (await getConfig());
  const enableRulesetIds: string[] = [];
  const disableRulesetIds: string[] = [];

  for (const id of ALL_STATIC_RULESETS) {
    if (config.enabled && config.staticRulesets[id]) {
      enableRulesetIds.push(id);
    } else {
      disableRulesetIds.push(id);
    }
  }

  await chrome.declarativeNetRequest.updateEnabledRulesets({
    enableRulesetIds,
    disableRulesetIds,
  });
}

/**
 * Updates only per-site allowlist dynamic rules (IDs 1..999) without recompiling filter subscriptions.
 */
export async function syncSiteAllowRules(explicitConfig?: NyxConfig): Promise<void> {
  const config = explicitConfig ?? (await getConfig());
  const existing = await chrome.declarativeNetRequest.getDynamicRules();
  const oldAllowIds = existing
    .filter((r) => r.id >= SITE_ALLOW_RULE_ID_START && r.id < COMPILED_RULE_ID_START)
    .map((r) => r.id);
  const newAllowRules = config.enabled ? buildSiteAllowRules(config) : [];

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds: oldAllowIds,
      addRules: newAllowRules,
    });
  } catch {
    if (oldAllowIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: oldAllowIds,
        addRules: [],
      });
    }
    await addRulesWithBinaryFallback(newAllowRules);
  }
}

/**
 * Synchronizes static rulesets, dynamic allowlists, custom rules, and compiled subscription rules.
 */
export async function syncAllRules(explicitConfig?: NyxConfig): Promise<SyncResult> {
  const config = explicitConfig ?? (await getConfig());
  await syncStaticRulesets(config);

  const existingDynamic = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingDynamic.map((r) => r.id);

  if (!config.enabled) {
    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    }
    await chrome.storage.local.set({
      [COSMETIC_CACHE_KEY]: [],
      [COSMETIC_DOMAIN_KEY]: [],
      [DYNAMIC_RULE_STATS_KEY]: {
        dynamicRuleCount: 0,
        cosmeticRuleCount: 0,
        skipped: 0,
        networkCap: MAX_COMPILED_NETWORK_RULES,
        truncated: false,
        updatedAt: Date.now(),
      },
    });
    return {
      dynamicRuleCount: 0,
      cosmeticRuleCount: 0,
      skipped: 0,
      networkCap: MAX_COMPILED_NETWORK_RULES,
      truncated: false,
    };
  }

  const siteAllowRules = buildSiteAllowRules(config);
  const allLines: string[] = [...config.customRules];

  // Prioritize custom rules -> regional/lightweight/fix lists -> heavy global lists
  const orderedSubs = [...config.subscriptions]
    .filter((s) => s.enabled)
    .sort((a, b) => (SUBSCRIPTION_PRIORITY[a.id] ?? 15) - (SUBSCRIPTION_PRIORITY[b.id] ?? 15));

  for (const sub of orderedSubs) {
    const text = await getSubscriptionText(sub.id);
    if (text) {
      const subLines = text.split(/\r?\n/);
      for (const l of subLines) {
        allLines.push(l);
      }
    }
  }

  const browserMaxDyn = chrome.declarativeNetRequest.MAX_NUMBER_OF_DYNAMIC_RULES || 30000;
  const browserMaxRegex = chrome.declarativeNetRequest.MAX_NUMBER_OF_REGEX_RULES || 1000;
  const maxNetworkBudget = Math.min(
    MAX_COMPILED_NETWORK_RULES,
    Math.max(0, browserMaxDyn - COMPILED_RULE_ID_START),
  );
  const maxRegexBudget = Math.min(850, Math.max(0, browserMaxRegex - 50));

  const compiled = compileFilterLines(allLines, {
    startingRuleId: COMPILED_RULE_ID_START,
    maxNetworkRules: maxNetworkBudget,
    maxRegexRules: maxRegexBudget,
  });

  const validCompiledRules = await filterSupportedDnrRules(compiled.networkRules);
  const finalDynamicRules = [...siteAllowRules, ...validCompiledRules];
  const totalSkipped = compiled.skipped + (compiled.networkRules.length - validCompiledRules.length);
  const truncated = compiled.networkRules.length >= maxNetworkBudget && totalSkipped > 0;

  const cosmeticRules: CompiledCosmeticRule[] = compiled.cosmeticRules;
  const domainOnlyRules = cosmeticRules.filter((r) => r.domains.length > 0 || Boolean(r.procedural));
  await chrome.storage.local.set({
    [COSMETIC_CACHE_KEY]: cosmeticRules,
    [COSMETIC_DOMAIN_KEY]: domainOnlyRules,
    [DYNAMIC_RULE_STATS_KEY]: {
      dynamicRuleCount: finalDynamicRules.length,
      compiledRuleCount: validCompiledRules.length,
      cosmeticRuleCount: cosmeticRules.length,
      skipped: totalSkipped,
      networkCap: maxNetworkBudget,
      truncated,
      updatedAt: Date.now(),
    },
  });

  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: finalDynamicRules,
    });
  } catch (err) {
    console.log('[NyxBlock] Bulk dynamic rule update fallback triggered:', err);
    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    }
    const allowApplied = await addRulesWithBinaryFallback(siteAllowRules);
    const compiledApplied = await addRulesWithBinaryFallback(validCompiledRules);
    console.info(
      `[NyxBlock] Applied ${allowApplied + compiledApplied}/${finalDynamicRules.length} dynamic rules after fallback.`,
    );
  }

  return {
    dynamicRuleCount: finalDynamicRules.length,
    cosmeticRuleCount: cosmeticRules.length,
    skipped: totalSkipped,
    networkCap: maxNetworkBudget,
    truncated,
  };
}

export async function getCompiledCosmeticRules(domainScopedOnly = false): Promise<CompiledCosmeticRule[]> {
  const key = domainScopedOnly ? COSMETIC_DOMAIN_KEY : COSMETIC_CACHE_KEY;
  const res = await chrome.storage.local.get(key);
  if (Array.isArray(res[key])) {
    return res[key] as CompiledCosmeticRule[];
  }
  if (domainScopedOnly) {
    const fallback = await chrome.storage.local.get(COSMETIC_CACHE_KEY);
    return Array.isArray(fallback[COSMETIC_CACHE_KEY])
      ? (fallback[COSMETIC_CACHE_KEY] as CompiledCosmeticRule[])
      : [];
  }
  return [];
}
