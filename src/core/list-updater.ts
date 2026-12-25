import { compileFilterLines } from './filter-parser';
import { syncAllRules, withConfigLock } from './dnr-manager';
import { getConfig, saveConfig, setSubscriptionText } from '../shared/storage';

interface SubUpdatePatch {
  lastUpdated?: number;
  ruleCount?: number;
  lastError?: string;
}

/**
 * Downloads enabled filter list subscriptions (or a specific one) in parallel and recompiles rules.
 */
export async function updateSubscriptions(targetId?: string): Promise<{ updated: number; errors: string[] }> {
  const initialConfig = await getConfig();
  let updated = 0;
  const errors: string[] = [];
  const patches = new Map<string, SubUpdatePatch>();

  const targets = initialConfig.subscriptions.filter((sub) => (targetId ? sub.id === targetId : sub.enabled));

  await Promise.all(
    targets.map(async (sub) => {
      try {
        const resp = await fetch(sub.url, { cache: 'no-store' });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        const text = await resp.text();
        await setSubscriptionText(sub.id, text);
        const previewCompile = compileFilterLines(text.split(/\r?\n/), {
          startingRuleId: 1,
          maxNetworkRules: 28000,
        });
        patches.set(sub.id, {
          lastUpdated: Date.now(),
          ruleCount: previewCompile.networkRules.length + previewCompile.cosmeticRules.length,
          lastError: undefined,
        });
        updated++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        patches.set(sub.id, { lastError: msg });
        errors.push(`${sub.name}: ${msg}`);
      }
    }),
  );

  await withConfigLock(async () => {
    const freshConfig = await getConfig();
    for (const sub of freshConfig.subscriptions) {
      const patch = patches.get(sub.id);
      if (patch) Object.assign(sub, patch);
    }
    await saveConfig(freshConfig);
    await syncAllRules(freshConfig);
  });

  return { updated, errors };
}
