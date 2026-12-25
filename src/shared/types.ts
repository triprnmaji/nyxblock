export type SiteMode = 'strict' | 'balanced' | 'off';

export type StaticRulesetId =
  | 'core_ads'
  | 'id_judol'
  | 'youtube'
  | 'spotify'
  | 'privacy_params';

export interface FilterSubscription {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  lastUpdated?: number;
  ruleCount?: number;
  lastError?: string;
}

export interface NyxConfig {
  enabled: boolean;
  defaultMode: Exclude<SiteMode, 'off'>;
  siteModes: Record<string, SiteMode>;
  staticRulesets: Record<StaticRulesetId, boolean>;
  customRules: string[];
  subscriptions: FilterSubscription[];
  autoUpdateHours: number;
  shields: {
    youtube: boolean;
    spotify: boolean;
    judol: boolean;
    popunder: boolean;
    cosmetic: boolean;
  };
  totalBlocked: number;
  pauseUntil?: number;
}

export interface CompiledCosmeticRule {
  domains: string[];
  excludedDomains: string[];
  selector: string;
  isException: boolean;
  style?: string;
  procedural?: {
    baseSelector: string;
    hasText?: { pattern: string; flags: string };
    upward?: number;
    removeNode?: boolean;
  };
}

export interface MatchedRuleLogEntry {
  id: string;
  timestamp: number;
  tabId: number;
  url: string;
  initiator?: string;
  type: string;
  ruleId: number;
  rulesetId: string;
}

export type RuntimeMessage =
  | { type: 'GET_STATUS'; tabId?: number; hostname?: string }
  | { type: 'SET_GLOBAL_ENABLED'; enabled: boolean }
  | { type: 'PAUSE_TEMP'; minutes?: number }
  | { type: 'SET_SITE_MODE'; hostname: string; mode: SiteMode }
  | { type: 'RESET_SITE_MODE'; hostname?: string }
  | { type: 'SET_SHIELD'; shield: keyof NyxConfig['shields']; enabled?: boolean }
  | { type: 'ADD_CUSTOM_RULE'; rule: string }
  | { type: 'REMOVE_CUSTOM_RULE'; rule: string }
  | { type: 'SYNC_RULES' }
  | { type: 'UPDATE_SUBSCRIPTIONS'; subscriptionId?: string }
  | { type: 'START_PICKER'; tabId: number; mode: 'pick' | 'zap' }
  | { type: 'GET_LOGS'; tabId?: number }
  | { type: 'CLEAR_LOGS' }
  | {
      type: 'REPORT_SCRIPT_BLOCK';
      count?: number;
      url?: string;
      source?: 'main-shield' | 'cosmetic';
      detailType?: string;
    };
