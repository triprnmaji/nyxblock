import { DEFAULT_CONFIG, getConfig, saveConfig } from '../shared/storage';
import { NyxConfig, StaticRulesetId } from '../shared/types';
import {
  PALETTE,
  at,
  attachSquash,
  burst,
  kira,
  later,
  lines,
  popElement,
  puff,
  ring,
  sfx,
  slash,
  ticks,
} from './sakuga-fx';

const RULESET_LABELS: Record<StaticRulesetId, string> = {
  core_ads: 'Core Global Ads & Surrogates',
  id_judol: 'Anti-Judol & Popunder Networks',
  youtube: 'YouTube Ad & Telemetry Network',
  spotify: 'Spotify Web Ad-Logic Network',
  privacy_params: 'Tracking Query Param Stripper',
};

const toastEl = document.getElementById('toast')!;
const sumRulesetsEl = document.getElementById('sum-rulesets')!;
const sumSubsEl = document.getElementById('sum-subs')!;
const sumCustomEl = document.getElementById('sum-custom')!;
let toastTimer: number | null = null;

function showToast(msg: string): void {
  toastEl.textContent = msg;
  toastEl.classList.add('visible');
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove('visible');
  }, 2600);
}

function createSwitch(
  checked: boolean,
  labelText: string,
  onChange: (val: boolean, el: HTMLElement) => void,
): HTMLLabelElement {
  const wrap = document.createElement('label');
  wrap.className = 'switch';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('role', 'switch');
  input.setAttribute('aria-label', labelText);
  input.checked = checked;
  input.addEventListener('change', () => onChange(input.checked, wrap));
  const track = document.createElement('span');
  track.className = 'switch-track';
  wrap.append(input, track);
  attachSquash(wrap, { low: 0.86, wide: 0.35 });
  return wrap;
}

async function render(preserveEditor = false): Promise<void> {
  const rulesetGrid = document.getElementById('rulesets-grid')!;
  const subsList = document.getElementById('subs-list')!;

  try {
    const config = await getConfig();

    const activeRulesets = Object.values(config.staticRulesets).filter(Boolean).length;
    const activeSubs = config.subscriptions.filter((s) => s.enabled).length;
    const activeCustom = config.customRules.filter((l) => l.trim() && !l.trim().startsWith('!')).length;
    sumRulesetsEl.textContent = `${activeRulesets}/5`;
    sumSubsEl.textContent = String(activeSubs);
    sumCustomEl.textContent = String(activeCustom);

    rulesetGrid.innerHTML = '';
    for (const id of Object.keys(RULESET_LABELS) as StaticRulesetId[]) {
      const row = document.createElement('div');
      row.className = 'toggle-row';
      const span = document.createElement('span');
      span.className = 'toggle-label';
      span.textContent = RULESET_LABELS[id];
      const sw = createSwitch(config.staticRulesets[id], RULESET_LABELS[id], async (val, el) => {
        const c = at(el);
        if (val) {
          burst(c.x, c.y, { r: 24, life: 0.3, accent: PALETTE.ok });
          ticks(c.x, c.y, { n: 5, r: 16, len: 10, dir: -Math.PI / 2, col: PALETTE.ok });
          sfx('kachi', c.x - 42, c.y - 24, { size: 54, col: PALETTE.ok, edge: PALETTE.line });
        } else {
          puff(c.x, c.y, { size: 8, n: 4, life: 0.38 });
          sfx('shu', c.x - 40, c.y - 22, { size: 50, col: PALETTE.accent, edge: PALETTE.line });
        }
        const latest = await getConfig();
        latest.staticRulesets[id] = val;
        if (id === 'youtube') latest.shields.youtube = val;
        if (id === 'spotify') latest.shields.spotify = val;
        if (id === 'id_judol') latest.shields.judol = val;
        await saveConfig(latest);
        await chrome.runtime.sendMessage({ type: 'SYNC_RULES' });
        await render(true);
        popElement(sumRulesetsEl, 0.82);
        showToast('Ruleset diperbarui');
      });
      row.append(span, sw);
      rulesetGrid.appendChild(row);
    }

    subsList.innerHTML = '';
    if (config.subscriptions.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'state-box';
      empty.innerHTML =
        '<strong>Belum ada filter list</strong><span>Tambahkan URL filter list di bawah untuk mulai sinkronisasi.</span>';
      subsList.appendChild(empty);
    } else {
      for (const sub of config.subscriptions) {
        const item = document.createElement('div');
        item.className = 'sub-item';

        const left = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'sub-name';
        title.textContent = sub.name;
        const meta = document.createElement('div');
        meta.className = `sub-meta mono${sub.lastError ? ' has-error' : ''}`;
        const updatedStr = sub.lastUpdated ? new Date(sub.lastUpdated).toLocaleString() : 'Belum diunduh';
        const errStr = sub.lastError ? ` · Error: ${sub.lastError}` : '';
        meta.textContent = `${sub.ruleCount ?? 0} rules · ${updatedStr}${errStr}`;
        left.append(title, meta);

        const right = document.createElement('div');
        right.className = 'sub-right';

        const updateOne = document.createElement('button');
        updateOne.type = 'button';
        updateOne.className = 'btn btn-subtle sync-btn';
        updateOne.textContent = 'Sync';
        const syncSquash = attachSquash(updateOne, { low: 0.86, wide: 0.36 });
        updateOne.addEventListener('click', async () => {
          const c = at(updateOne);
          syncSquash.pop(1.08);
          ticks(c.x, c.y, { n: 4, r: 16, len: 10, dir: -Math.PI / 2, col: PALETTE.fill });
          updateOne.disabled = true;
          updateOne.textContent = 'SYNC...';
          await chrome.runtime.sendMessage({ type: 'UPDATE_SUBSCRIPTIONS', subscriptionId: sub.id });
          burst(c.x, c.y, { r: 26, life: 0.32, accent: PALETTE.ok });
          kira(c.x + 18, c.y - 14, { r: 10, stroke: PALETTE.ok });
          sfx('pon', c.x - 42, c.y - 24, { size: 54, col: PALETTE.ok, edge: PALETTE.line });
          await render(true);
          showToast(`List "${sub.name}" diperbarui`);
        });

        const sw = createSwitch(sub.enabled, `Aktifkan ${sub.name}`, async (val, el) => {
          const c = at(el);
          if (val) {
            burst(c.x, c.y, { r: 22, life: 0.28, accent: PALETTE.ok });
            ticks(c.x, c.y, { n: 4, r: 16, len: 9, dir: -Math.PI / 2, col: PALETTE.ok });
            sfx('kachi', c.x - 40, c.y - 22, { size: 50, col: PALETTE.ok, edge: PALETTE.line });
          } else {
            puff(c.x, c.y, { size: 7, n: 4, life: 0.36 });
            sfx('shu', c.x - 36, c.y - 20, { size: 46, col: PALETTE.accent, edge: PALETTE.line });
          }
          const latest = await getConfig();
          const target = latest.subscriptions.find((s) => s.id === sub.id);
          if (target) target.enabled = val;
          await saveConfig(latest);
          if (val && !sub.lastUpdated) {
            await chrome.runtime.sendMessage({ type: 'UPDATE_SUBSCRIPTIONS', subscriptionId: sub.id });
          } else {
            await chrome.runtime.sendMessage({ type: 'SYNC_RULES' });
          }
          await render(true);
          popElement(sumSubsEl, 0.82);
        });

        right.append(updateOne, sw);
        item.append(left, right);
        subsList.appendChild(item);
      }
    }

    if (!preserveEditor) {
      const customArea = document.getElementById('custom-rules') as HTMLTextAreaElement;
      customArea.value = config.customRules.join('\n');
    }

    // Render DNR rule quota status / warning
    const quotaEl = document.getElementById('quota-warning')!;
    const statsRes = await chrome.storage.local.get('nyx_dynamic_rule_stats');
    const stats = statsRes.nyx_dynamic_rule_stats as
      | {
          dynamicRuleCount?: number;
          compiledRuleCount?: number;
          networkCap?: number;
          skipped?: number;
          truncated?: boolean;
        }
      | undefined;
    const compiledUsed = stats?.compiledRuleCount ?? stats?.dynamicRuleCount ?? 0;
    if (stats?.truncated || (compiledUsed > 0 && stats?.networkCap && compiledUsed >= stats.networkCap * 0.9)) {
      quotaEl.textContent = stats.truncated
        ? `Kuota DNR tercapai (${compiledUsed}/${stats.networkCap} compiled rule aktif, ${stats.skipped ?? 0} dilewati). Custom rules & ABPindo diprioritaskan; matikan list berat jika perlu.`
        : `Pemakaian kuota DNR tinggi: ${compiledUsed}/${stats.networkCap} compiled rule aktif.`;
      quotaEl.classList.add('visible');
    } else {
      quotaEl.classList.remove('visible');
      quotaEl.textContent = '';
    }

    // Render site mode overrides list
    const siteListEl = document.getElementById('site-modes-list')!;
    const resetSitesBtn = document.getElementById('btn-reset-sites') as HTMLButtonElement;
    const siteEntries = Object.entries(config.siteModes).sort(([a], [b]) => a.localeCompare(b));
    resetSitesBtn.disabled = siteEntries.length === 0;
    siteListEl.innerHTML = '';

    if (siteEntries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'state-box';
      empty.innerHTML =
        '<strong>Belum ada override situs</strong><span>Semua domain menggunakan mode default (Strict).</span>';
      siteListEl.appendChild(empty);
    } else {
      for (const [domain, mode] of siteEntries) {
        const row = document.createElement('div');
        row.className = 'site-override-row';

        const left = document.createElement('div');
        left.className = 'site-override-left';
        const hostSpan = document.createElement('span');
        hostSpan.className = 'sub-name mono';
        hostSpan.style.marginBottom = '0';
        hostSpan.textContent = domain;

        const tag = document.createElement('span');
        tag.className = mode === 'off' ? 'tag tag-accent' : mode === 'balanced' ? 'tag tag-amber' : 'tag tag-ok';
        const tagInner = document.createElement('span');
        tagInner.textContent = mode.toUpperCase();
        tag.appendChild(tagInner);
        left.append(hostSpan, tag);

        const removeBtn = document.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn btn-subtle sync-btn';
        removeBtn.textContent = 'Hapus';
        const rmSquash = attachSquash(removeBtn, { low: 0.88, wide: 0.34 });
        removeBtn.addEventListener('click', async () => {
          const c = at(removeBtn);
          rmSquash.pop(1.08);
          puff(c.x, c.y, { size: 7, n: 4, life: 0.34 });
          try {
            const res = (await chrome.runtime.sendMessage({ type: 'RESET_SITE_MODE', hostname: domain })) as {
              ok?: boolean;
              error?: string;
            };
            if (res?.ok === false) throw new Error(res.error || 'Gagal menghapus override');
            await render(true);
            showToast(`Override ${domain} dihapus`);
          } catch (err) {
            showToast(`Error: ${err instanceof Error ? err.message : 'Gagal menghapus override'}`);
          }
        });

        row.append(left, removeBtn);
        siteListEl.appendChild(row);
      }
    }
  } catch {
    rulesetGrid.innerHTML =
      '<div class="state-box is-error"><strong>Gagal memuat konfigurasi</strong><span>Muat ulang halaman ini atau periksa status ekstensi.</span></div>';
    subsList.innerHTML = '';
  }
}

const updateAllBtn = document.getElementById('btn-update-all') as HTMLButtonElement;
const addSubBtn = document.getElementById('btn-add-sub') as HTMLButtonElement;
const saveRulesBtn = document.getElementById('btn-save-rules') as HTMLButtonElement;
const resetRulesBtn = document.getElementById('btn-reset-rules') as HTMLButtonElement;
const resetSitesBtn = document.getElementById('btn-reset-sites') as HTMLButtonElement;
const exportBtn = document.getElementById('btn-export') as HTMLButtonElement;
const importLabel = document.querySelector<HTMLElement>('.file-btn')!;

const updateAllSquash = attachSquash(updateAllBtn, { low: 0.85, wide: 0.38, baseTransform: 'skewX(-9deg)' });
const addSubSquash = attachSquash(addSubBtn, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' });
const saveRulesSquash = attachSquash(saveRulesBtn, { low: 0.84, wide: 0.4, baseTransform: 'skewX(-9deg)' });
const resetRulesSquash = attachSquash(resetRulesBtn, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' });
const resetSitesSquash = attachSquash(resetSitesBtn, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' });
const exportSquash = attachSquash(exportBtn, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' });
const importSquash = attachSquash(importLabel, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' });

updateAllBtn.addEventListener('click', async () => {
  const c0 = at(updateAllBtn);
  const label = updateAllBtn.querySelector('.un')!;
  updateAllSquash.pop(1.08);
  ticks(c0.x, c0.y, { n: 5, r: 22, len: 12, dir: -Math.PI / 2, col: PALETTE.accent });
  lines(c0.x, c0.y, { n: 6, dir: Math.PI, len: 56, spread: 20, col: PALETTE.fill });

  updateAllBtn.disabled = true;
  label.textContent = 'MENGUNDUH...';
  try {
    const res = (await chrome.runtime.sendMessage({ type: 'UPDATE_SUBSCRIPTIONS' })) as {
      ok?: boolean;
      error?: string;
      result?: { updated: number; errors: string[] };
    };
    if (res?.ok === false) throw new Error(res.error || 'Update gagal');

    const c = at(updateAllBtn);
    updateAllSquash.pop(1.12);
    burst(c.x, c.y, { r: 44, life: 0.38, accent: PALETTE.ok });
    ring(c.x, c.y + 12, { rx: 72, ry: 20, col: PALETTE.ok });
    sfx('don', c.x - 56, c.y - 34, { size: 78, col: PALETTE.ok, edge: PALETTE.line });
    await render(true);
    popElement(sumSubsEl, 0.8);
    showToast(`Selesai: ${res.result?.updated ?? 0} list diperbarui`);
  } catch (err) {
    showToast(`Error: ${err instanceof Error ? err.message : 'Gagal update'}`);
  } finally {
    updateAllBtn.disabled = false;
    label.textContent = 'Update Semua List';
  }
});

addSubBtn.addEventListener('click', async () => {
  const nameEl = document.getElementById('new-sub-name') as HTMLInputElement;
  const urlEl = document.getElementById('new-sub-url') as HTMLInputElement;
  const name = nameEl.value.trim();
  const url = urlEl.value.trim();
  const c = at(addSubBtn);

  if (!name || !url.startsWith('http')) {
    puff(c.x, c.y, { size: 8, n: 4, life: 0.38 });
    sfx('shu', c.x - 36, c.y - 26, { size: 52, col: PALETTE.accent, edge: PALETTE.line });
    showToast('Masukkan nama dan URL https yang valid');
    return;
  }

  addSubSquash.pop(1.1);
  slash(c.x, c.y, { len: 96, thick: 12, col: PALETTE.ok });
  sfx('pon', c.x - 36, c.y - 32, { size: 68, col: PALETTE.ok, edge: PALETTE.line });

  try {
    const config = await getConfig();
    config.subscriptions.push({
      id: `custom-${Date.now()}`,
      name,
      url,
      enabled: true,
    });
    await saveConfig(config);
    nameEl.value = '';
    urlEl.value = '';
    await chrome.runtime.sendMessage({ type: 'UPDATE_SUBSCRIPTIONS' });
    await render(true);
    popElement(sumSubsEl, 0.8);
    showToast('Subscription ditambahkan');
  } catch (err) {
    showToast(`Error: ${err instanceof Error ? err.message : 'Gagal tambah list'}`);
  }
});

saveRulesBtn.addEventListener('click', async () => {
  const customArea = document.getElementById('custom-rules') as HTMLTextAreaElement;
  const label = saveRulesBtn.querySelector('.un')!;
  const info = document.getElementById('compile-info')!;

  // Immediate anticipation beat on click (never feels dead while compiling!)
  const c0 = at(saveRulesBtn);
  saveRulesSquash.pop(1.09);
  slash(c0.x, c0.y, { len: 112, thick: 13, col: PALETTE.accent });
  lines(c0.x + 48, c0.y, { n: 7, dir: 0, len: 64, spread: 20, col: PALETTE.fill });

  saveRulesBtn.disabled = true;
  label.textContent = 'COMPILING...';

  try {
    const config = await getConfig();
    config.customRules = customArea.value.split(/\r?\n/);
    await saveConfig(config);
    const res = (await chrome.runtime.sendMessage({ type: 'SYNC_RULES' })) as {
      ok?: boolean;
      error?: string;
      sync?: { dynamicRuleCount: number; cosmeticRuleCount: number; skipped: number };
    };
    if (res?.ok === false) throw new Error(res.error || 'Sync gagal');

    if (res.sync) {
      info.textContent = `AKTIF: ${res.sync.dynamicRuleCount} NETWORK · ${res.sync.cosmeticRuleCount} COSMETIC (${res.sync.skipped} SKIP)`;
      popElement(info, 0.86);
    }

    // Impact hit beat right at the button's current position
    const c = at(saveRulesBtn);
    saveRulesSquash.pop(1.13);
    burst(c.x, c.y, { r: 44, life: 0.38, accent: PALETTE.accent });
    ring(c.x, c.y + 12, { rx: 74, ry: 20, col: PALETTE.fill });
    sfx('don', c.x + 88, c.y - 34, { size: 78, col: PALETTE.fill, edge: PALETTE.line });
    later(110, () => kira(c.x - 44, c.y - 20, { r: 11, stroke: PALETTE.ok }));

    await render(true);
    popElement(sumCustomEl, 0.8);
    showToast('Custom rules tersimpan & dikompilasi');
  } catch (err) {
    showToast(`Error: ${err instanceof Error ? err.message : 'Gagal compile rules'}`);
  } finally {
    saveRulesBtn.disabled = false;
    label.textContent = 'Simpan & Compile';
  }
});

resetRulesBtn.addEventListener('click', async () => {
  const c = at(resetRulesBtn);
  const customArea = document.getElementById('custom-rules') as HTMLTextAreaElement;
  resetRulesSquash.pop(1.1);
  slash(c.x, c.y, { len: 96, thick: 11, col: PALETTE.accent });
  puff(c.x, c.y, { size: 9, n: 5, life: 0.4 });
  sfx('shu', c.x + 48, c.y - 30, { size: 62, col: PALETTE.accent, edge: PALETTE.line });

  try {
    const config = await getConfig();
    config.customRules = [...DEFAULT_CONFIG.customRules];
    customArea.value = config.customRules.join('\n');
    await saveConfig(config);
    await chrome.runtime.sendMessage({ type: 'SYNC_RULES' });
    await render(false);
    popElement(sumCustomEl, 0.8);
    showToast('Custom rules di-reset ke bawaan');
  } catch (err) {
    showToast(`Error: ${err instanceof Error ? err.message : 'Gagal reset'}`);
  }
});

resetSitesBtn.addEventListener('click', async () => {
  const c = at(resetSitesBtn);
  resetSitesSquash.pop(1.08);
  slash(c.x, c.y, { len: 80, thick: 10, col: PALETTE.accent });
  puff(c.x, c.y, { size: 8, n: 4, life: 0.36 });
  try {
    const res = (await chrome.runtime.sendMessage({ type: 'RESET_SITE_MODE' })) as {
      ok?: boolean;
      error?: string;
    };
    if (res?.ok === false) throw new Error(res.error || 'Gagal mereset override');
    await render(true);
    showToast('Semua override mode situs di-reset');
  } catch (err) {
    showToast(`Error: ${err instanceof Error ? err.message : 'Gagal mereset override'}`);
  }
});

exportBtn.addEventListener('click', async () => {
  const c = at(exportBtn);
  exportSquash.pop(1.1);
  burst(c.x, c.y, { r: 34, life: 0.34, accent: PALETTE.ok });
  kira(c.x + 28, c.y - 20, { r: 11, stroke: PALETTE.ok });
  sfx('pon', c.x - 40, c.y - 34, { size: 64, col: PALETTE.ok, edge: PALETTE.line });

  const config = await getConfig();
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nyxblock-config-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Konfigurasi diekspor ke JSON');
});

document.getElementById('import-file')!.addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const c = at(importLabel);
  const text = await file.text();
  try {
    const parsed = JSON.parse(text) as Partial<NyxConfig>;
    const merged: NyxConfig = { ...structuredClone(DEFAULT_CONFIG), ...parsed };
    await saveConfig(merged);
    await chrome.runtime.sendMessage({ type: 'SYNC_RULES' });
    importSquash.pop(1.12);
    burst(c.x, c.y, { r: 42, life: 0.38, accent: PALETTE.ok });
    ring(c.x, c.y + 10, { rx: 68, ry: 18, col: PALETTE.ok });
    sfx('don', c.x - 42, c.y - 34, { size: 74, col: PALETTE.ok, edge: PALETTE.line });
    await render(false);
    showToast('Konfigurasi berhasil diimpor');
  } catch {
    puff(c.x, c.y, { size: 9, n: 4, life: 0.4 });
    sfx('shu', c.x - 36, c.y - 28, { size: 54, col: PALETTE.accent, edge: PALETTE.line });
    showToast('File JSON tidak valid');
  }
  input.value = '';
});

render().catch(console.error);
