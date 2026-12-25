import { FilterSubscription, NyxConfig, SiteMode } from './types';

export const DEFAULT_SUBSCRIPTIONS: FilterSubscription[] = [
  {
    id: 'peter-lowe',
    name: "Peter Lowe's Ad & Tracking List (Ringan)",
    url: 'https://pgl.yoyo.org/adservers/serverlist.php?hostformat=adblockplus&showintro=0&mimetype=plaintext',
    enabled: true,
  },
  {
    id: 'abpindo',
    name: 'ABPindo (Iklan & Judol Web Indonesia)',
    url: 'https://raw.githubusercontent.com/ABPindo/indonesianadblockrules/master/subscriptions/abpindo.txt',
    enabled: true,
  },
  {
    id: 'ublock-quick-fixes',
    name: 'uBlock Origin Quick Fixes',
    url: 'https://ublockorigin.github.io/uAssets/filters/quick-fixes.txt',
    enabled: true,
  },
  {
    id: 'ublock-filters',
    name: 'uBlock Origin Filters (Ads & Anti-Adblock)',
    url: 'https://ublockorigin.github.io/uAssets/filters/filters.txt',
    enabled: true,
  },
  {
    id: 'ublock-badware',
    name: 'uBlock Origin Badware Risks (Malvertising & Fake Browser)',
    url: 'https://ublockorigin.github.io/uAssets/filters/badware.txt',
    enabled: true,
  },
  {
    id: 'ublock-privacy',
    name: 'uBlock Origin Privacy (Trackers)',
    url: 'https://ublockorigin.github.io/uAssets/filters/privacy.txt',
    enabled: true,
  },
  {
    id: 'ublock-annoyances',
    name: 'uBlock Origin Annoyances (Popups & Overlays)',
    url: 'https://ublockorigin.github.io/uAssets/filters/annoyances-others.txt',
    enabled: true,
  },
  {
    id: 'easylist',
    name: 'EasyList (Global Ads - Berat)',
    url: 'https://easylist.to/easylist/easylist.txt',
    enabled: false,
  },
  {
    id: 'easyprivacy',
    name: 'EasyPrivacy (Global Trackers)',
    url: 'https://easylist.to/easylist/easyprivacy.txt',
    enabled: false,
  },
  {
    id: 'hagezi-pro',
    name: 'HaGeZi Multi PRO (DNS/Adblock)',
    url: 'https://cdn.jsdelivr.net/gh/hagezi/dns-blocklists@latest/adblock/pro.txt',
    enabled: false,
  },
];

export const DEFAULT_CONFIG: NyxConfig = {
  enabled: true,
  defaultMode: 'strict',
  siteModes: {},
  staticRulesets: {
    core_ads: true,
    id_judol: true,
    youtube: true,
    spotify: true,
    privacy_params: true,
  },
  customRules: [
    '! Contoh custom rule NyxBlock (Network & Cosmetic)',
    '! ||ads.example.com^',
    '! example.com##.sticky-judol-banner',
    '! ##div:has-text(/Slot Gacor|Maxwin|Bonus New Member/i):upward(1)',
  ],
  subscriptions: DEFAULT_SUBSCRIPTIONS,
  autoUpdateHours: 12,
  shields: {
    youtube: true,
    spotify: true,
    judol: true,
    popunder: true,
    cosmetic: true,
  },
  totalBlocked: 0,
};

const CONFIG_KEY = 'nyx_config';
const SUB_CACHE_PREFIX = 'nyx_sub_cache_';

export async function getConfig(): Promise<NyxConfig> {
  const res = await chrome.storage.local.get(CONFIG_KEY);
  const stored = res[CONFIG_KEY] as Partial<NyxConfig> | undefined;
  if (!stored) {
    return structuredClone(DEFAULT_CONFIG);
  }
  return {
    ...structuredClone(DEFAULT_CONFIG),
    ...stored,
    siteModes: { ...(stored.siteModes ?? {}) },
    staticRulesets: { ...DEFAULT_CONFIG.staticRulesets, ...(stored.staticRulesets ?? {}) },
    shields: { ...DEFAULT_CONFIG.shields, ...(stored.shields ?? {}) },
    subscriptions: mergeSubscriptions(stored.subscriptions),
    customRules: Array.isArray(stored.customRules) ? stored.customRules : [...DEFAULT_CONFIG.customRules],
  };
}

function mergeSubscriptions(stored?: FilterSubscription[]): FilterSubscription[] {
  if (!stored || stored.length === 0) return structuredClone(DEFAULT_SUBSCRIPTIONS);
  const byId = new Map(stored.map((s) => [s.id, s]));
  const merged = DEFAULT_SUBSCRIPTIONS.map((def) => ({
    ...def,
    ...(byId.get(def.id) ?? {}),
  }));
  for (const item of stored) {
    if (!DEFAULT_SUBSCRIPTIONS.some((d) => d.id === item.id)) {
      merged.push(item);
    }
  }
  return merged;
}

export async function saveConfig(config: NyxConfig): Promise<void> {
  await chrome.storage.local.set({ [CONFIG_KEY]: config });
}

export async function setSubscriptionText(id: string, text: string): Promise<void> {
  await chrome.storage.local.set({ [`${SUB_CACHE_PREFIX}${id}`]: text });
}

export async function getSubscriptionText(id: string): Promise<string> {
  const key = `${SUB_CACHE_PREFIX}${id}`;
  const res = await chrome.storage.local.get(key);
  return typeof res[key] === 'string' ? (res[key] as string) : '';
}

export function getConfiguredSiteMode(config: NyxConfig, hostname: string): SiteMode {
  const clean = normalizeHost(hostname);
  if (!clean) return config.defaultMode;
  if (config.siteModes[clean]) return config.siteModes[clean];
  // Walk parent domains so allowlisting example.com covers sub.example.com
  const parts = clean.split('.');
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join('.');
    if (config.siteModes[parent]) return config.siteModes[parent];
  }
  return config.defaultMode;
}

export function getParentEffectiveMode(config: NyxConfig, normalizedHost: string): SiteMode {
  const parts = normalizedHost.split('.');
  for (let i = 1; i < parts.length - 1; i++) {
    const parent = parts.slice(i).join('.');
    if (config.siteModes[parent]) return config.siteModes[parent];
  }
  return config.defaultMode;
}

export function resolveSiteMode(config: NyxConfig, hostname: string): SiteMode {
  if (!config.enabled) return 'off';
  return getConfiguredSiteMode(config, hostname);
}

export function normalizeHost(raw: string): string {
  return raw.trim().toLowerCase().replace(/^www\./, '');
}
