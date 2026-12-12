import { compileFilterLines } from './filter-parser';
import { getConfig, getSubscriptionText } from '../shared/storage';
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

export interface SyncResult {
  dynamicRuleCount: number;
  cosmeticRuleCount: number;
  skipped: number;
}

/**
 * Synchronizes static rulesets, dynamic allowlists, custom rules, and compiled subscription rules.
 */
export async function syncAllRules(explicitConfig?: NyxConfig): Promise<SyncResult> {
  const config = explicitConfig ?? (await getConfig());

  // 1. Toggle static rulesets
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

  // 2. Build dynamic rules (allowlist + custom + subscriptions)
  const existingDynamic = await chrome.declarativeNetRequest.getDynamicRules();
  const removeRuleIds = existingDynamic.map((r) => r.id);

  if (!config.enabled) {
    if (removeRuleIds.length > 0) {
      await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    }
    await chrome.storage.local.set({
      [COSMETIC_CACHE_KEY]: [],
      [COSMETIC_DOMAIN_KEY]: [],
    });
    return { dynamicRuleCount: 0, cosmeticRuleCount: 0, skipped: 0 };
  }

  const addRules: chrome.declarativeNetRequest.Rule[] = [];
  let nextId = 1;

  // Site allowlists (mode === 'off') get highest priority allowAllRequests + allow
  for (const [domain, mode] of Object.entries(config.siteModes)) {
    if (mode !== 'off') continue;
    addRules.push({
      id: nextId++,
      priority: 10000,
      action: { type: 'allowAllRequests' as chrome.declarativeNetRequest.RuleActionType },
      condition: {
        requestDomains: [domain],
        resourceTypes: [
          'main_frame' as chrome.declarativeNetRequest.ResourceType,
          'sub_frame' as chrome.declarativeNetRequest.ResourceType,
        ],
      },
    });
    addRules.push({
      id: nextId++,
      priority: 10000,
      action: { type: 'allow' as chrome.declarativeNetRequest.RuleActionType },
      condition: {
        initiatorDomains: [domain],
      },
    });
  }

  // Gather custom rules + enabled subscriptions
  const allLines: string[] = [...config.customRules];

  for (const sub of config.subscriptions) {
    if (!sub.enabled) continue;
    const text = await getSubscriptionText(sub.id);
    if (text) {
      const subLines = text.split(/\r?\n/);
      for (const l of subLines) {
        allLines.push(l);
      }
    }
  }

  const maxNetworkBudget = Math.max(0, 28000 - addRules.length);
  const compiled = compileFilterLines(allLines, {
    startingRuleId: nextId,
    maxNetworkRules: maxNetworkBudget,
    maxRegexRules: 850,
  });

  const finalDynamicRules = [...addRules, ...compiled.networkRules];

  // Persist compiled cosmetic rules immediately BEFORE DNR update so cosmetic fixes take effect in <50ms
  const cosmeticRules: CompiledCosmeticRule[] = compiled.cosmeticRules;
  const domainOnlyRules = cosmeticRules.filter((r) => r.domains.length > 0 || Boolean(r.procedural));
  await chrome.storage.local.set({
    [COSMETIC_CACHE_KEY]: cosmeticRules,
    [COSMETIC_DOMAIN_KEY]: domainOnlyRules,
    [DYNAMIC_RULE_STATS_KEY]: {
      dynamicRuleCount: finalDynamicRules.length,
      cosmeticRuleCount: cosmeticRules.length,
      updatedAt: Date.now(),
    },
  });

  // Apply atomically (with safe chunk fallback if any unexpected rule fails Chrome validation)
  try {
    await chrome.declarativeNetRequest.updateDynamicRules({
      removeRuleIds,
      addRules: finalDynamicRules,
    });
  } catch (err) {
    console.log('[NyxBlock] Bulk dynamic rule update fallback triggered:', err);
    await chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds, addRules: [] });
    let applied = 0;
    const chunkSize = 200;
    for (let i = 0; i < finalDynamicRules.length; i += chunkSize) {
      const slice = finalDynamicRules.slice(i, i + chunkSize);
      try {
        await chrome.declarativeNetRequest.updateDynamicRules({ addRules: slice });
        applied += slice.length;
      } catch {
        for (const single of slice) {
          try {
            await chrome.declarativeNetRequest.updateDynamicRules({ addRules: [single] });
            applied++;
          } catch {
            // Skip rule rejected by DNR engine
          }
        }
      }
    }
    console.info(`[NyxBlock] Applied ${applied}/${finalDynamicRules.length} dynamic rules after fallback.`);
  }

  return {
    dynamicRuleCount: finalDynamicRules.length,
    cosmeticRuleCount: cosmeticRules.length,
    skipped: compiled.skipped,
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
