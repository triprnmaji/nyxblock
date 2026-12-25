import { CompiledCosmeticRule } from '../shared/types';

export interface ParsedFilterResult {
  networkRules: chrome.declarativeNetRequest.Rule[];
  cosmeticRules: CompiledCosmeticRule[];
  skipped: number;
}

type DnrResourceType = chrome.declarativeNetRequest.ResourceType;
type DnrDomainType = chrome.declarativeNetRequest.DomainType;
type DnrRuleActionType = chrome.declarativeNetRequest.RuleActionType;

const VALID_RESOURCE_TYPES: Record<string, DnrResourceType> = {
  script: 'script' as DnrResourceType,
  image: 'image' as DnrResourceType,
  stylesheet: 'stylesheet' as DnrResourceType,
  css: 'stylesheet' as DnrResourceType,
  subdocument: 'sub_frame' as DnrResourceType,
  sub_frame: 'sub_frame' as DnrResourceType,
  frame: 'sub_frame' as DnrResourceType,
  xmlhttprequest: 'xmlhttprequest' as DnrResourceType,
  xhr: 'xmlhttprequest' as DnrResourceType,
  fetch: 'xmlhttprequest' as DnrResourceType,
  media: 'media' as DnrResourceType,
  font: 'font' as DnrResourceType,
  object: 'object' as DnrResourceType,
  ping: 'ping' as DnrResourceType,
  beacon: 'ping' as DnrResourceType,
  websocket: 'websocket' as DnrResourceType,
  document: 'main_frame' as DnrResourceType,
  doc: 'main_frame' as DnrResourceType,
  main_frame: 'main_frame' as DnrResourceType,
  popup: 'main_frame' as DnrResourceType,
  other: 'other' as DnrResourceType,
};

const VALID_DOMAIN_RE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/;
const VALID_COSMETIC_DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*(?:\.\*|\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)$/;
const UNSUPPORTED_COSMETIC_RE =
  /(:matches-css\(|:matches-path\(|:xpath\(|:-abp-|:watch-attr\(|:min-text-length\(|:nth-ancestor\(|:remove-attr\(|:remove-class\()/i;
const CATASTROPHIC_SELECTOR_RE =
  /^(\*|html|body|head|main|div|span|p|a|img|video|audio|section|article|header|nav|footer)(\s*[>+~ ]\s*(\*|div|span|p|a|img|video))*\s*$/i;

const MAX_DYNAMIC_RULES = 28000;
const MAX_DYNAMIC_REGEX = 900;

/**
 * Checks whether a regex is safe for Chrome's RE2 DNR engine (linear-time, no lookarounds/backrefs).
 */
export function isSafeDnrRegex(pattern: string): boolean {
  // Chrome RE2 DNR enforces a strict 2KB compiled regex memory cap
  if (!pattern || pattern.length > 140) return false;
  // Disallow lookaheads, lookbehinds, backreferences, and non-ASCII control hazards
  if (/\(\?[=!<]/.test(pattern)) return false;
  if (/\\[1-9]/.test(pattern)) return false;
  // Ensure JS RegExp compiles and only uses basic ASCII
  if (/[^\x00-\x7F]/.test(pattern)) return false;
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

/**
 * Parses a list of Adblock/EasyList/uBO filter lines into Chrome DNR network rules and cosmetic rules.
 */
export function compileFilterLines(
  lines: string[],
  options?: { startingRuleId?: number; maxNetworkRules?: number; maxRegexRules?: number },
): ParsedFilterResult {
  const startingRuleId = options?.startingRuleId ?? 1000;
  const maxNetworkRules = options?.maxNetworkRules ?? MAX_DYNAMIC_RULES;
  const maxRegexRules = options?.maxRegexRules ?? MAX_DYNAMIC_REGEX;

  const networkRules: chrome.declarativeNetRequest.Rule[] = [];
  const cosmeticRules: CompiledCosmeticRule[] = [];
  const seenNetworkKeys = new Set<string>();
  let nextId = startingRuleId;
  let regexCount = 0;
  let skipped = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('!') || line.startsWith('# ') || line === '#' || line.startsWith('[')) {
      continue;
    }

    // Scriptlet / cosmetic / extended CSS lines must never fall through to network rule parsing
    if (
      line.includes('##') ||
      line.includes('#@#') ||
      line.includes('#$#') ||
      line.includes('#@$#')
    ) {
      if (line.includes('##+js(') || line.includes('#@#+js(')) {
        skipped++;
        continue;
      }
      const cosmetic = parseCosmeticLine(line);
      if (cosmetic) {
        cosmeticRules.push(cosmetic);
      } else {
        skipped++;
      }
      continue;
    }

    if (networkRules.length >= maxNetworkRules) {
      skipped++;
      continue;
    }

    const parsedNet = parseNetworkLine(line, nextId);
    if (!parsedNet) {
      skipped++;
      continue;
    }

    if (parsedNet.condition.regexFilter) {
      if (regexCount >= maxRegexRules) {
        skipped++;
        continue;
      }
      regexCount++;
    }

    const dedupKey = `${parsedNet.action.type}|${parsedNet.condition.urlFilter ?? parsedNet.condition.regexFilter}|${(parsedNet.condition.initiatorDomains ?? []).join(',')}`;
    if (seenNetworkKeys.has(dedupKey)) {
      continue;
    }
    seenNetworkKeys.add(dedupKey);
    networkRules.push(parsedNet);
    nextId++;
  }

  return { networkRules, cosmeticRules, skipped };
}

export function parseCosmeticLine(line: string): CompiledCosmeticRule | null {
  let isException = false;
  let sepIdx = line.indexOf('#@#');
  let sepLen = 3;

  if (sepIdx !== -1) {
    isException = true;
  } else {
    sepIdx = line.indexOf('##');
    sepLen = 2;
  }

  if (sepIdx === -1) return null;
  // Ignore extended AdGuard #$# / #@$# CSS injection rules that aren't standard selectors
  if (line.includes('#$#') || line.includes('#@$#')) return null;

  const domainStr = line.slice(0, sepIdx).trim();
  const rawSelector = line.slice(sepIdx + sepLen).trim();
  if (!rawSelector || UNSUPPORTED_COSMETIC_RE.test(rawSelector) || CATASTROPHIC_SELECTOR_RE.test(rawSelector)) {
    return null;
  }

  const domains: string[] = [];
  const excludedDomains: string[] = [];

  if (domainStr) {
    for (const part of domainStr.split(',')) {
      const d = part.trim().toLowerCase();
      if (!d) continue;
      const clean = d.startsWith('~') ? d.slice(1) : d;
      if (!VALID_COSMETIC_DOMAIN_RE.test(clean)) return null;
      if (d.startsWith('~')) {
        excludedDomains.push(clean);
      } else {
        domains.push(clean);
      }
    }
  }

  // Parse :style(...) CSS injection rules cleanly (e.g. site.com##body:style(overflow: auto !important))
  const styleIdx = rawSelector.indexOf(':style(');
  if (styleIdx !== -1) {
    if (!rawSelector.endsWith(')')) return null;
    const baseSel = rawSelector.slice(0, styleIdx).trim();
    const rawCss = rawSelector.slice(styleIdx + ':style('.length, -1).trim();
    if (!baseSel || /[{}<>]/.test(baseSel)) return null;
    if (baseSel.includes(':has-text(') || baseSel.includes(':upward(') || baseSel.includes(':remove()')) {
      return null;
    }
    const isCatastrophic = CATASTROPHIC_SELECTOR_RE.test(baseSel);
    if (isCatastrophic && (domains.length === 0 || /display\s*:\s*none/i.test(rawCss))) {
      return null;
    }
    const safeCss = sanitizeStyleDeclarations(rawCss);
    if (!safeCss) return null;
    return {
      domains,
      excludedDomains,
      selector: baseSel,
      isException,
      style: safeCss,
    };
  }

  // Parse procedural extensions: :has-text(...), :upward(N), :remove()
  const procedural = parseProceduralSelector(rawSelector);
  if (procedural) {
    return {
      domains,
      excludedDomains,
      selector: rawSelector,
      isException,
      procedural,
    };
  }

  return {
    domains,
    excludedDomains,
    selector: rawSelector,
    isException,
  };
}

/**
 * Validates and sanitizes inline CSS declarations from :style(...) cosmetic rules.
 */
function sanitizeStyleDeclarations(rawCss: string): string | null {
  if (!rawCss || rawCss.length > 512) return null;
  if (/[{}<>]/.test(rawCss)) return null;
  if (/(url\s*\(|expression\s*\(|@import|behavior\s*:|-moz-binding|javascript\s*:)/i.test(rawCss)) {
    return null;
  }
  const declarations = rawCss
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean);
  if (declarations.length === 0) return null;
  for (const decl of declarations) {
    const colon = decl.indexOf(':');
    if (colon <= 0) return null;
    const prop = decl.slice(0, colon).trim();
    const val = decl.slice(colon + 1).trim();
    if (!/^[a-z-]+$/i.test(prop) || !val) return null;
  }
  return `${declarations.join('; ')};`;
}

function parseProceduralSelector(raw: string): CompiledCosmeticRule['procedural'] | undefined {
  const hasProceduralMarker =
    raw.includes(':has-text(') || raw.includes(':upward(') || raw.endsWith(':remove()');
  if (!hasProceduralMarker) return undefined;

  let working = raw;
  let removeNode = false;
  let upward: number | undefined;
  let hasText: { pattern: string; flags: string } | undefined;

  if (working.endsWith(':remove()')) {
    removeNode = true;
    working = working.slice(0, -':remove()'.length);
  }

  const upwardMatch = working.match(/:upward\((\d+)\)\s*$/);
  if (upwardMatch && upwardMatch[1]) {
    upward = Math.max(1, Math.min(10, Number.parseInt(upwardMatch[1], 10)));
    working = working.slice(0, upwardMatch.index);
  }

  const hasTextIdx = working.indexOf(':has-text(');
  if (hasTextIdx !== -1 && working.endsWith(')')) {
    const arg = working.slice(hasTextIdx + ':has-text('.length, -1).trim();
    working = working.slice(0, hasTextIdx);
    const regexMatch = arg.match(/^\/(.+)\/([gimsuy]*)$/);
    if (regexMatch && regexMatch[1]) {
      hasText = { pattern: regexMatch[1], flags: regexMatch[2] || 'i' };
    } else {
      const escaped = arg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      hasText = { pattern: escaped, flags: 'i' };
    }
  }

  const baseSelector = working.trim() || '*';
  return {
    baseSelector,
    hasText,
    upward,
    removeNode,
  };
}

function parseNetworkLine(line: string, id: number): chrome.declarativeNetRequest.Rule | null {
  let working = line;
  let isAllow = false;
  if (working.startsWith('@@')) {
    isAllow = true;
    working = working.slice(2);
  }

  // Split pattern and $options
  let pattern = working;
  let optionsStr = '';
  const dollarIdx = findOptionsSeparator(working);
  if (dollarIdx !== -1) {
    pattern = working.slice(0, dollarIdx);
    optionsStr = working.slice(dollarIdx + 1);
  }

  if (!pattern && !optionsStr) return null;

  const condition: chrome.declarativeNetRequest.RuleCondition = {};
  let priority = isAllow ? 20 : 10;

  // Parse pattern
  if (pattern.startsWith('/') && pattern.endsWith('/') && pattern.length > 2) {
    const regexBody = pattern.slice(1, -1);
    if (!isSafeDnrRegex(regexBody)) return null;
    condition.regexFilter = regexBody;
  } else {
    // Strip trailing caret/pipe quirks carefully while keeping DNR urlFilter semantics
    const urlFilter = normalizeUrlFilter(pattern);
    if (!urlFilter) return null;
    condition.urlFilter = urlFilter;
  }

  // Parse $options
  if (optionsStr) {
    const tokens = optionsStr.split(',').map((t) => t.trim()).filter(Boolean);
    const includeTypes: chrome.declarativeNetRequest.ResourceType[] = [];
    const excludeTypes: chrome.declarativeNetRequest.ResourceType[] = [];
    const includeDomains: string[] = [];
    const excludeDomains: string[] = [];

    let matchAllTypes = false;
    for (const token of tokens) {
      const lower = token.toLowerCase();
      if (lower === 'all') {
        matchAllTypes = true;
        continue;
      }
      if (lower === 'important') {
        priority = isAllow ? 50 : 30;
        continue;
      }
      if (lower === 'third-party' || lower === '3p') {
        condition.domainType = 'thirdParty' as DnrDomainType;
        continue;
      }
      if (lower === '~third-party' || lower === 'first-party' || lower === '1p') {
        condition.domainType = 'firstParty' as DnrDomainType;
        continue;
      }
      if (lower === 'match-case') {
        condition.isUrlFilterCaseSensitive = true;
        continue;
      }
      if (lower.startsWith('domain=') || lower.startsWith('from=')) {
        const prefixLen = lower.startsWith('domain=') ? 'domain='.length : 'from='.length;
        const domList = lower.slice(prefixLen).split('|');
        let hadInvalidInclude = false;
        for (const d of domList) {
          const clean = d.trim();
          if (!clean) continue;
          if (clean.startsWith('~')) {
            const targetDom = clean.slice(1);
            if (VALID_DOMAIN_RE.test(targetDom)) {
              excludeDomains.push(targetDom);
            }
          } else if (VALID_DOMAIN_RE.test(clean)) {
            includeDomains.push(clean);
          } else {
            hadInvalidInclude = true;
          }
        }
        // Do not accidentally widen a domain-restricted rule into a global rule
        if (hadInvalidInclude && includeDomains.length === 0) {
          return null;
        }
        continue;
      }
      // Unsupported advanced modifiers like redirect=, csp=, removeparam= in text rules
      if (lower.includes('=')) {
        return null;
      }
      if (lower.startsWith('~')) {
        const rt = VALID_RESOURCE_TYPES[lower.slice(1)];
        if (!rt) return null;
        excludeTypes.push(rt);
      } else {
        const rt = VALID_RESOURCE_TYPES[lower];
        if (!rt) return null;
        includeTypes.push(rt);
      }
    }

    if (!matchAllTypes) {
      if (includeTypes.length > 0) {
        condition.resourceTypes = Array.from(new Set(includeTypes));
      } else if (excludeTypes.length > 0) {
        condition.excludedResourceTypes = Array.from(new Set(excludeTypes));
      }
    }

    if (includeDomains.length > 0) {
      condition.initiatorDomains = includeDomains;
    }
    if (excludeDomains.length > 0) {
      condition.excludedInitiatorDomains = excludeDomains;
    }
  }

  return {
    id,
    priority,
    action: { type: (isAllow ? 'allow' : 'block') as DnrRuleActionType },
    condition,
  };
}

function findOptionsSeparator(rule: string): number {
  // Regex rule /.../$options — find unescaped closing '/' followed by '$' or end-of-line
  if (rule.startsWith('/')) {
    let escaped = false;
    for (let i = 1; i < rule.length; i++) {
      const ch = rule[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '/') {
        const rest = rule.slice(i + 1);
        if (rest === '') return -1;
        if (rest.startsWith('$')) return i + 1;
        // Otherwise it's a path-like urlFilter (e.g. /ads/iklan/*$image), fall through to '$'
        break;
      }
    }
  }
  const idx = rule.lastIndexOf('$');
  return idx > 0 ? idx : -1;
}

function normalizeUrlFilter(pattern: string): string | null {
  if (!pattern || pattern === '*') return null;
  // Chrome DNR urlFilter requires printable ASCII, no whitespace, and no malformed anchors/double-$ options
  if (/[^\x21-\x7E]/.test(pattern) || /\s/.test(pattern) || pattern.includes('$')) return null;
  if (pattern.length < 3 || pattern.length > 2048) return null;
  if (/^\|\|?[*^]/.test(pattern)) return null;
  // In DNR urlFilter, '||' is only valid at the start and '|' only at start or end
  const bodyWithoutAnchors = pattern.replace(/^\|\|?/, '').replace(/\|$/, '');
  if (bodyWithoutAnchors.includes('|')) return null;
  return pattern;
}

function hostMatchesPattern(host: string, pattern: string): boolean {
  if (pattern.endsWith('.*')) {
    const base = pattern.slice(0, -2);
    const dotBase = `.${base}.`;
    return (host.startsWith(`${base}.`) && host.indexOf('.', base.length + 1) === -1) ||
      host.includes(dotBase);
  }
  return host === pattern || host.endsWith('.' + pattern);
}

/**
 * Evaluates whether a cosmetic rule applies to a given hostname.
 */
export function cosmeticRuleMatchesHost(rule: CompiledCosmeticRule, hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (rule.excludedDomains.some((d) => hostMatchesPattern(host, d))) {
    return false;
  }
  if (rule.domains.length === 0) {
    return true;
  }
  return rule.domains.some((d) => hostMatchesPattern(host, d));
}
