import { compileFilterLines } from './filter-parser';
import { syncAllRules } from './dnr-manager';
import { getConfig, saveConfig, setSubscriptionText } from '../shared/storage';

/**
 * Downloads enabled filter list subscriptions (or a specific one) in parallel and recompiles rules.
 */
export async function updateSubscriptions(targetId?: string): Promise<{ updated: number; errors: string[] }> {
  const config = await getConfig();
  let updated = 0;
  const errors: string[] = [];

  const targets = config.subscriptions.filter((sub) => (targetId ? sub.id === targetId : sub.enabled));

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
        sub.lastUpdated = Date.now();
        sub.ruleCount = previewCompile.networkRules.length + previewCompile.cosmeticRules.length;
        sub.lastError = undefined;
        updated++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        sub.lastError = msg;
        errors.push(`${sub.name}: ${msg}`);
      }
    }),
  );

  await saveConfig(config);
  await syncAllRules(config);
  return { updated, errors };
}
