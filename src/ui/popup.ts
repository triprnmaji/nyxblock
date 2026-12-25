import { NyxConfig, SiteMode } from '../shared/types';
import { PALETTE, at, attachSquash, burst, popElement, puff, ring, sfx, slash, ticks } from './sakuga-fx';

interface StatusResponse {
  config: NyxConfig;
  tabId: number;
  tabBlocked: number;
  siteMode: SiteMode;
  configuredSiteMode?: SiteMode;
  dynamicRuleCount: number;
}

interface ActionResponse {
  ok?: boolean;
  error?: string;
}

let activeTabId = -1;
let activeWindowId = -1;
let activeHostname = '';
let currentConfig: NyxConfig | null = null;
let powerBusy = false;
let modeBusy = false;
let shieldBusy = false;

const errorBox = document.getElementById('popup-error')!;
const statTabEl = document.getElementById('stat-tab')!;
const toggleGlobalBtn = document.getElementById('toggle-global') as HTMLButtonElement;
const pauseTempBtn = document.getElementById('btn-pause-10m') as HTMLButtonElement;
const pauseLabelEl = document.getElementById('pause-label')!;
const segEls = Array.from(document.querySelectorAll<HTMLElement>('#shield-segs i'));
const meterTextEl = document.getElementById('shield-meter-text')!;
const modeBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.mode-btn'));

function formatCompact(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

function showError(msg: string | null): void {
  if (!msg) {
    errorBox.classList.remove('visible');
    errorBox.textContent = '';
    return;
  }
  errorBox.textContent = msg;
  errorBox.classList.add('visible');
}

function renderModeButtons(activeMode: SiteMode): void {
  for (const btn of modeBtns) {
    const mode = btn.dataset.mode as SiteMode;
    const isActive = mode === activeMode;
    btn.classList.remove('active', 'active-off');
    btn.disabled = !activeHostname;
    btn.setAttribute('aria-pressed', String(isActive));
    if (isActive) {
      btn.classList.add(mode === 'off' ? 'active-off' : 'active');
    }
  }
}

async function refresh(preserveError = false): Promise<void> {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab?.id ?? -1;
    activeWindowId = tab?.windowId ?? -1;
    try {
      activeHostname = tab?.url && tab.url.startsWith('http') ? new URL(tab.url).hostname : '';
    } catch {
      activeHostname = '';
    }

    const res = (await chrome.runtime.sendMessage({
      type: 'GET_STATUS',
      tabId: activeTabId,
      hostname: activeHostname,
    })) as StatusResponse | undefined;

    if (!res || !res.config) {
      throw new Error('Respons status engine tidak valid.');
    }

    currentConfig = res.config;
    if (!preserveError) showError(null);

    const enabled = Boolean(res.config.enabled);
    const pauseUntil = res.config.pauseUntil ?? 0;
    const pauseRemainMs = !enabled && pauseUntil > Date.now() ? pauseUntil - Date.now() : 0;
    const pauseRemainMins = pauseRemainMs > 0 ? Math.max(1, Math.ceil(pauseRemainMs / 60_000)) : 0;

    document.body.dataset.state = enabled ? 'on' : 'off';

    const statusText = document.getElementById('status-text')!;
    const powerLabel = document.getElementById('power-label')!;
    statusText.textContent = enabled
      ? 'SHIELD ONLINE'
      : pauseRemainMins > 0
        ? `TEMP PAUSED (${pauseRemainMins}M)`
        : 'SYSTEM PAUSED';
    powerLabel.textContent = enabled ? 'ARMED' : 'PAUSED';
    toggleGlobalBtn.setAttribute('aria-pressed', String(enabled));

    pauseTempBtn.classList.toggle('active', pauseRemainMins > 0);
    pauseLabelEl.textContent = pauseRemainMins > 0 ? `${pauseRemainMins}M` : '10M';
    pauseTempBtn.title =
      pauseRemainMins > 0
        ? `Sedang jeda sementara (${pauseRemainMins} menit tersisa)`
        : 'Jeda sementara 10 menit (otomatis aktif lagi)';

    statTabEl.textContent = formatCompact(res.tabBlocked);
    document.getElementById('stat-total')!.textContent = formatCompact(res.config.totalBlocked);
    document.getElementById('stat-rules')!.textContent = formatCompact(res.dynamicRuleCount);
    document.getElementById('site-host')!.textContent = activeHostname || '(internal page)';

    const displayedMode = res.configuredSiteMode ?? res.siteMode;
    renderModeButtons(displayedMode);

    const shieldOrder: Array<keyof NyxConfig['shields']> = ['youtube', 'spotify', 'judol', 'popunder'];
    let armedCount = 0;
    for (const chip of document.querySelectorAll<HTMLButtonElement>('.shield-chip')) {
      const key = chip.dataset.shield as keyof NyxConfig['shields'];
      const isOn = Boolean(res.config.shields[key]);
      if (isOn) armedCount++;
      chip.classList.toggle('on', isOn);
      chip.setAttribute('aria-pressed', String(isOn));
      const stateEl = chip.querySelector('.shield-state');
      if (stateEl) stateEl.textContent = isOn ? 'ON' : 'OFF';
    }

    shieldOrder.forEach((key, idx) => {
      const seg = segEls[idx];
      if (seg) seg.classList.toggle('lit', Boolean(res.config.shields[key]));
    });
    meterTextEl.textContent = `${armedCount}/4 SHIELD`;
  } catch {
    showError('Gagal membaca status engine. Coba muat ulang ekstensi.');
  }
}

const powerSquash = attachSquash(toggleGlobalBtn, { low: 0.84, wide: 0.42, baseTransform: 'skewX(-9deg)' });
const pauseSquash = attachSquash(pauseTempBtn, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' });
const modeSquashes = new Map<HTMLElement, { pop: (scale?: number) => void }>();
for (const btn of modeBtns) {
  modeSquashes.set(btn, attachSquash(btn, { low: 0.86, wide: 0.36, baseTransform: 'skewX(-9deg)' }));
}
for (const el of document.querySelectorAll<HTMLElement>('.shield-chip, .tool-btn')) {
  attachSquash(el, { low: 0.88, wide: 0.4 });
}

pauseTempBtn.addEventListener('click', async () => {
  if (!currentConfig || powerBusy) return;
  powerBusy = true;
  pauseTempBtn.disabled = true;
  let hadError = false;
  const c = at(pauseTempBtn);
  pauseSquash.pop(1.08);
  puff(c.x, c.y, { size: 7, n: 4, life: 0.36 });
  sfx('shu', c.x - 24, c.y + 18, { size: 40, col: PALETTE.amber, edge: PALETTE.line });

  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'PAUSE_TEMP',
      minutes: 10,
    })) as ActionResponse | undefined;
    if (!res || res.ok === false) {
      throw new Error(res?.error || 'Gagal menjeda sementara.');
    }
    showError(null);
  } catch (err) {
    hadError = true;
    showError(err instanceof Error ? err.message : 'Gagal menjeda sementara.');
  } finally {
    powerBusy = false;
    pauseTempBtn.disabled = false;
    await refresh(hadError);
  }
});

toggleGlobalBtn.addEventListener('click', async () => {
  if (!currentConfig || powerBusy) return;
  powerBusy = true;
  toggleGlobalBtn.disabled = true;
  let hadError = false;

  const nextEnabled = !currentConfig.enabled;
  const c = at(toggleGlobalBtn);
  powerSquash.pop(1.12);

  if (nextEnabled) {
    burst(c.x, c.y, { r: 36, life: 0.35, accent: PALETTE.ok });
    ring(c.x, c.y + 8, { rx: 52, ry: 14, col: PALETTE.ok });
    sfx('don', c.x - 44, c.y + 28, { size: 52, col: PALETTE.ok, edge: PALETTE.line });
    popElement(statTabEl, 0.84);
  } else {
    puff(c.x, c.y, { size: 8, n: 4, life: 0.4 });
    sfx('shu', c.x - 38, c.y + 24, { size: 46, col: PALETTE.accent, edge: PALETTE.line });
  }

  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'SET_GLOBAL_ENABLED',
      enabled: nextEnabled,
    })) as ActionResponse | undefined;
    if (!res || res.ok === false) {
      throw new Error(res?.error || 'Gagal mengubah status NyxBlock.');
    }
    showError(null);
  } catch (err) {
    hadError = true;
    showError(err instanceof Error ? err.message : 'Gagal mengubah status NyxBlock.');
  } finally {
    powerBusy = false;
    toggleGlobalBtn.disabled = false;
    await refresh(hadError);
  }
});

for (const btn of modeBtns) {
  btn.addEventListener('click', async () => {
    if (!activeHostname || modeBusy) return;
    modeBusy = true;
    let hadError = false;

    const mode = btn.dataset.mode as SiteMode;
    const c = at(btn);
    modeSquashes.get(btn)?.pop(1.1);

    if (mode === 'strict') {
      slash(c.x, c.y, { len: 74, thick: 10, col: PALETTE.accent });
      sfx('kachi', c.x + 28, c.y - 24, { size: 44, col: PALETTE.fill, edge: PALETTE.line });
    } else if (mode === 'balanced') {
      ticks(c.x, c.y, { n: 5, r: 16, len: 10, dir: -Math.PI / 2, col: PALETTE.fill });
      sfx('kachi', c.x + 22, c.y - 22, { size: 40, col: PALETTE.fill, edge: PALETTE.line });
    } else {
      puff(c.x, c.y, { size: 7, n: 4, life: 0.36 });
      sfx('shu', c.x - 16, c.y - 22, { size: 38, col: PALETTE.accent, edge: PALETTE.line });
    }

    renderModeButtons(mode);

    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'SET_SITE_MODE',
        hostname: activeHostname,
        mode,
      })) as ActionResponse | undefined;
      if (!res || res.ok === false) {
        throw new Error(res?.error || 'Gagal mengubah mode situs.');
      }
      showError(null);
    } catch (err) {
      hadError = true;
      showError(err instanceof Error ? err.message : 'Gagal mengubah mode situs.');
    } finally {
      modeBusy = false;
      await refresh(hadError);
    }
  });
}

for (const chip of document.querySelectorAll<HTMLButtonElement>('.shield-chip')) {
  chip.addEventListener('click', async () => {
    if (shieldBusy) return;
    shieldBusy = true;
    let hadError = false;

    const key = chip.dataset.shield as keyof NyxConfig['shields'];
    const nextVal = !chip.classList.contains('on');
    const c = at(chip);

    if (nextVal) {
      burst(c.x, c.y, { r: 22, life: 0.28, accent: PALETTE.ok });
      ticks(c.x, c.y, { n: 4, r: 14, len: 10, dir: -Math.PI / 2, col: PALETTE.ok });
      sfx('pon', c.x + 24, c.y - 18, { size: 38, col: PALETTE.ok, edge: PALETTE.line });
    } else {
      puff(c.x, c.y, { size: 6, n: 3, life: 0.34 });
    }

    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'SET_SHIELD',
        shield: key,
        enabled: nextVal,
      })) as ActionResponse | undefined;
      if (!res || res.ok === false) {
        throw new Error(res?.error || 'Gagal mengubah modul shield.');
      }
      showError(null);
    } catch (err) {
      hadError = true;
      showError(err instanceof Error ? err.message : 'Gagal mengubah modul shield.');
    } finally {
      shieldBusy = false;
      await refresh(hadError);
    }
  });
}

document.getElementById('btn-pick')!.addEventListener('click', async () => {
  if (activeTabId < 0) return;
  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'START_PICKER',
      tabId: activeTabId,
      mode: 'pick',
    })) as ActionResponse | undefined;
    if (!res || res.ok === false) {
      showError(res?.error || 'Tab tidak mendukung picker.');
      return;
    }
    window.close();
  } catch {
    showError('Tab tidak mendukung picker.');
  }
});

document.getElementById('btn-zap')!.addEventListener('click', async () => {
  if (activeTabId < 0) return;
  try {
    const res = (await chrome.runtime.sendMessage({
      type: 'START_PICKER',
      tabId: activeTabId,
      mode: 'zap',
    })) as ActionResponse | undefined;
    if (!res || res.ok === false) {
      showError(res?.error || 'Tab tidak mendukung zapper.');
      return;
    }
    window.close();
  } catch {
    showError('Tab tidak mendukung zapper.');
  }
});

document.getElementById('btn-logger')!.addEventListener('click', async () => {
  if (activeWindowId >= 0 && chrome.sidePanel?.open) {
    await chrome.sidePanel.open({ windowId: activeWindowId });
    window.close();
  } else {
    chrome.tabs.create({ url: chrome.runtime.getURL('ui/logger.html') });
  }
});

document.getElementById('btn-options')!.addEventListener('click', () => {
  chrome.runtime.openOptionsPage();
});

refresh().catch(console.error);
