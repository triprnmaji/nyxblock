import { MatchedRuleLogEntry } from '../shared/types';
import { PALETTE, at, attachSquash, burst, puff, sfx, slash, ticks } from './sakuga-fx';

const listEl = document.getElementById('log-list')!;
const countEl = document.getElementById('log-count')!;
const filterEl = document.getElementById('filter-input') as HTMLInputElement;
const onlyTabEl = document.getElementById('only-active-tab') as HTMLInputElement;
const clearBtn = document.getElementById('btn-clear') as HTMLButtonElement;
const tabToggleWrap = onlyTabEl.closest('.switch') as HTMLElement | null;

const clearSquash = attachSquash(clearBtn, { low: 0.86, wide: 0.38, baseTransform: 'skewX(-9deg)' });
if (tabToggleWrap) attachSquash(tabToggleWrap, { low: 0.86, wide: 0.35 });

function tagClassForRuleset(rulesetId: string): string {
  if (rulesetId === 'id_judol' || rulesetId === 'youtube' || rulesetId === 'main-shield') return 'tag tag-accent';
  if (rulesetId === 'spotify') return 'tag tag-ok';
  if (rulesetId === '_dynamic' || rulesetId === 'cosmetic') return 'tag tag-amber';
  return 'tag';
}

function renderState(title: string, detail: string, isError = false): void {
  listEl.innerHTML = '';
  const box = document.createElement('div');
  box.className = `state-box${isError ? ' is-error' : ''}`;
  const heading = document.createElement('strong');
  heading.textContent = title;
  const sub = document.createElement('span');
  sub.textContent = detail;
  box.append(heading, sub);
  listEl.appendChild(box);
}

async function fetchAndRender(): Promise<void> {
  try {
    let tabId: number | undefined;
    if (onlyTabEl.checked) {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      tabId = tab?.id;
    }

    const res = (await chrome.runtime.sendMessage({ type: 'GET_LOGS', tabId })) as {
      logs: MatchedRuleLogEntry[];
    };
    const q = filterEl.value.trim().toLowerCase();
    const logs = (res.logs ?? []).filter((item) => {
      if (!q) return true;
      return (
        item.url.toLowerCase().includes(q) ||
        item.rulesetId.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    });

    countEl.textContent = String(logs.length);
    listEl.innerHTML = '';

    if (logs.length === 0) {
      renderState(
        q ? 'Tidak ada hasil yang cocok' : 'Belum ada request terblokir',
        q
          ? 'Coba kata kunci domain atau ruleset lain.'
          : 'Buka situs atau reload tab untuk melihat request yang ditahan secara langsung.',
      );
      return;
    }

    for (const item of logs.slice(0, 150)) {
      const row = document.createElement('article');
      row.className = 'log-item';
      row.dataset.ruleset = item.rulesetId;

      let domain = '';
      try {
        domain = new URL(item.url).hostname;
      } catch {
        domain = '';
      }

      const time = new Date(item.timestamp).toLocaleTimeString();

      const meta = document.createElement('div');
      meta.className = 'log-meta';
      const metaLeft = document.createElement('span');
      metaLeft.className = 'log-meta-left';

      const pill = document.createElement('span');
      pill.className = tagClassForRuleset(item.rulesetId);
      const pillInner = document.createElement('span');
      pillInner.textContent = item.rulesetId;
      pill.appendChild(pillInner);

      metaLeft.append(pill, document.createTextNode(`#${item.ruleId} · ${item.type}`));

      const metaRight = document.createElement('span');
      metaRight.className = 'mono';
      metaRight.textContent = time;
      meta.append(metaLeft, metaRight);

      const urlDiv = document.createElement('div');
      urlDiv.className = 'log-url mono';
      urlDiv.textContent = item.url;

      const actions = document.createElement('div');
      actions.className = 'log-actions';

      if (domain) {
        const allowBtn = document.createElement('button');
        allowBtn.type = 'button';
        allowBtn.className = 'btn btn-subtle mini-btn';
        allowBtn.textContent = `+ Allow ${domain}`;
        const allowSquash = attachSquash(allowBtn, { low: 0.88, wide: 0.34 });
        allowBtn.addEventListener('click', async () => {
          const c = at(allowBtn);
          allowSquash.pop(1.09);
          burst(c.x, c.y, { r: 24, life: 0.3, accent: PALETTE.ok });
          ticks(c.x, c.y, { n: 4, r: 14, len: 9, dir: -Math.PI / 2, col: PALETTE.ok });
          sfx('pon', c.x + 34, c.y - 20, { size: 46, col: PALETTE.ok, edge: PALETTE.line });
          await chrome.runtime.sendMessage({ type: 'ADD_CUSTOM_RULE', rule: `@@||${domain}^` });
          allowBtn.textContent = 'ALLOWED';
          allowBtn.disabled = true;
        });

        const blockBtn = document.createElement('button');
        blockBtn.type = 'button';
        blockBtn.className = 'btn btn-danger mini-btn';
        blockBtn.textContent = `+ Block ${domain}`;
        const blockSquash = attachSquash(blockBtn, { low: 0.88, wide: 0.34 });
        blockBtn.addEventListener('click', async () => {
          const c = at(blockBtn);
          blockSquash.pop(1.09);
          slash(c.x, c.y, { len: 72, thick: 9, col: PALETTE.accent });
          sfx('kachi', c.x + 34, c.y - 20, { size: 48, col: PALETTE.fill, edge: PALETTE.line });
          await chrome.runtime.sendMessage({ type: 'ADD_CUSTOM_RULE', rule: `||${domain}^` });
          blockBtn.textContent = 'BLOCKED';
          blockBtn.disabled = true;
        });

        actions.append(allowBtn, blockBtn);
      }

      row.append(meta, urlDiv, actions);
      listEl.appendChild(row);
    }
  } catch {
    renderState(
      'Gagal memuat log jaringan',
      'Service worker belum merespons. Coba tutup lalu buka ulang Live Logger.',
      true,
    );
  }
}

clearBtn.addEventListener('click', async () => {
  const c = at(clearBtn);
  clearSquash.pop(1.1);
  slash(c.x, c.y, { len: 70, thick: 9, col: PALETTE.accent });
  puff(c.x, c.y, { size: 8, n: 4, life: 0.38 });
  sfx('shu', c.x - 42, c.y + 20, { size: 50, col: PALETTE.accent, edge: PALETTE.line });
  await chrome.runtime.sendMessage({ type: 'CLEAR_LOGS' });
  await fetchAndRender();
});

filterEl.addEventListener('input', () => fetchAndRender().catch(console.error));
onlyTabEl.addEventListener('change', () => {
  if (tabToggleWrap) {
    const c = at(tabToggleWrap);
    if (onlyTabEl.checked) {
      ticks(c.x, c.y, { n: 4, r: 14, len: 9, dir: -Math.PI / 2, col: PALETTE.ok });
      sfx('kachi', c.x - 24, c.y - 18, { size: 42, col: PALETTE.ok, edge: PALETTE.line });
    } else {
      puff(c.x, c.y, { size: 6, n: 3, life: 0.34 });
    }
  }
  fetchAndRender().catch(console.error);
});

fetchAndRender().catch(console.error);
window.setInterval(() => fetchAndRender().catch(() => {}), 1500);
