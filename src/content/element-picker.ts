/**
 * Interactive Element Picker & Zapper (runs inside Shadow DOM so site CSS cannot break it).
 * - Zap mode: single click removes element immediately for this session only (no rule saved).
 * - Pick mode: click selects target, previews matched element count, and requires explicit "Simpan Rule"
 *   confirmation so broad selectors like `div > div` are never saved accidentally.
 */
export function launchElementPicker(
  mode: 'pick' | 'zap',
  onSaveRule: (selector: string) => Promise<void>,
): void {
  const EXISTING_ID = '__nyx_picker_host';
  document.getElementById(EXISTING_ID)?.remove();

  const host = document.createElement('div');
  host.id = EXISTING_ID;
  host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  const accent = mode === 'zap' ? '#f2b33d' : '#f0544f';
  const accentBg = mode === 'zap' ? 'rgba(242, 179, 61, 0.16)' : 'rgba(240, 84, 79, 0.16)';
  style.textContent = `
    .nyx-highlight {
      position: fixed;
      pointer-events: none;
      border: 2px solid ${accent};
      background: ${accentBg};
      transition: all 55ms cubic-bezier(0.22, 1, 0.36, 1);
      box-sizing: border-box;
    }
    .nyx-hud {
      position: fixed;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      pointer-events: auto;
      background: #171a1f;
      color: #f3f1eb;
      border: 1px solid #687082;
      clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 10px 100%, 0 calc(100% - 10px));
      padding: 10px 16px;
      font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
      font-size: 13px;
      display: flex;
      align-items: center;
      gap: 10px;
      box-shadow: 0 14px 30px rgba(0, 0, 0, 0.52);
      max-width: 94vw;
      flex-wrap: wrap;
    }
    .nyx-badge {
      background: ${accent};
      color: #0f1114;
      padding: 3px 10px;
      font-weight: 900;
      font-size: 11.5px;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      font-style: italic;
      transform: skewX(-9deg);
    }
    .nyx-sel {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      color: #f3f1eb;
      max-width: 360px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-size: 12px;
    }
    .nyx-count {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11.5px;
      font-weight: 700;
      color: #50cfa0;
      white-space: nowrap;
    }
    .nyx-count.warn {
      color: #ff7872;
    }
    .nyx-btn {
      background: #20242b;
      color: #f3f1eb;
      border: 1px solid #687082;
      padding: 5px 11px;
      cursor: pointer;
      font-size: 11.5px;
      font-weight: 800;
      font-style: italic;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      transform: skewX(-9deg);
    }
    .nyx-btn:hover { background: #292e38; border-color: #f3f1eb; }
    .nyx-btn.primary {
      background: #f0544f;
      border-color: #f0544f;
      color: #0f1114;
    }
    .nyx-btn.primary:hover { background: #ff6963; }
    .nyx-btn:focus-visible { outline: 2px solid #f3f1eb; outline-offset: 2px; }
    .nyx-hidden { display: none; }
  `;

  const highlight = document.createElement('div');
  highlight.className = 'nyx-highlight';
  highlight.style.display = 'none';

  const hud = document.createElement('div');
  hud.className = 'nyx-hud';
  hud.innerHTML = `
    <span class="nyx-badge">${mode === 'zap' ? 'Zap' : 'Pick'}</span>
    <span class="nyx-sel">${
      mode === 'zap'
        ? 'Klik elemen iklan untuk hapus sementara (ESC batal)'
        : 'Klik elemen untuk pilih, lalu konfirmasi (ESC batal)'
    }</span>
    <span class="nyx-count nyx-hidden" id="nyx-count"></span>
    <button class="nyx-btn primary nyx-hidden" id="nyx-save">Simpan Rule</button>
    <button class="nyx-btn nyx-hidden" id="nyx-repick">Pilih Ulang</button>
    <button class="nyx-btn" id="nyx-cancel">Batal</button>
  `;

  shadow.append(style, highlight, hud);
  (document.documentElement || document.body).appendChild(host);

  const selLabel = shadow.querySelector('.nyx-sel') as HTMLElement;
  const countLabel = shadow.getElementById('nyx-count') as HTMLElement;
  const saveBtn = shadow.getElementById('nyx-save') as HTMLButtonElement;
  const repickBtn = shadow.getElementById('nyx-repick') as HTMLButtonElement;
  const cancelBtn = shadow.getElementById('nyx-cancel') as HTMLButtonElement;

  let currentTarget: HTMLElement | null = null;
  let currentSelector = '';
  let locked = false;

  const isGenericPolymerId = (id: string): boolean =>
    /^(content|contents|container|details|meta|thumbnail|dismissible|wrapper|main|primary|secondary|header|footer|title|text|button|icon|label|img|overlay)$/i.test(
      id,
    );

  const segmentFor = (el: HTMLElement): string => {
    const tag = el.tagName.toLowerCase();
    if (el.id && !/^\d/.test(el.id) && !isGenericPolymerId(el.id)) {
      const idSel = `#${CSS.escape(el.id)}`;
      if (document.querySelectorAll(idSel).length === 1) {
        return idSel;
      }
    }
    const classes = Array.from(el.classList)
      .filter((c) => c.length > 2 && c.length < 40 && !/^\d/.test(c) && c !== 'style-scope')
      .slice(0, 2);
    if (classes.length > 0) {
      return `${tag}${classes.map((c) => `.${CSS.escape(c)}`).join('')}`;
    }
    // Use :nth-of-type so we never emit a wildcard `div > div` selector
    const parent = el.parentElement;
    if (parent) {
      const sameTagSiblings = Array.from(parent.children).filter((s) => s.tagName === el.tagName);
      if (sameTagSiblings.length > 1) {
        const idx = sameTagSiblings.indexOf(el) + 1;
        return `${tag}:nth-of-type(${idx})`;
      }
    }
    return tag;
  };

  const buildSelector = (el: HTMLElement): string => {
    const parts: string[] = [];
    let cur: HTMLElement | null = el;
    for (let depth = 0; depth < 4 && cur && cur !== document.body && cur !== document.documentElement; depth++) {
      const seg = segmentFor(cur);
      parts.unshift(seg);
      const candidate = parts.join(' > ');
      try {
        const matchCount = document.querySelectorAll(candidate).length;
        if (matchCount === 1 || seg.startsWith('#')) {
          return candidate;
        }
      } catch {
        // continue climbing
      }
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };

  const updatePreview = (el: HTMLElement, selector: string) => {
    const rect = el.getBoundingClientRect();
    highlight.style.display = 'block';
    highlight.style.top = `${rect.top}px`;
    highlight.style.left = `${rect.left}px`;
    highlight.style.width = `${rect.width}px`;
    highlight.style.height = `${rect.height}px`;
    selLabel.textContent = selector;

    let count = 1;
    try {
      count = document.querySelectorAll(selector).length;
    } catch {
      count = 1;
    }
    countLabel.textContent = count > 5 ? `! ${count} elemen` : `${count} elemen`;
    countLabel.classList.toggle('warn', count > 5);
    countLabel.classList.remove('nyx-hidden');
  };

  const cleanup = () => {
    document.removeEventListener('mousemove', onMove, true);
    document.removeEventListener('click', onClick, true);
    document.removeEventListener('keydown', onKey, true);
    host.remove();
  };

  const onMove = (e: MouseEvent) => {
    if (locked) return;
    const el = document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null;
    if (!el || el === host || host.contains(el) || el === document.documentElement || el === document.body) {
      return;
    }
    currentTarget = el;
    currentSelector = buildSelector(el);
    updatePreview(el, currentSelector);
  };

  const commitRule = async () => {
    if (!currentTarget || !currentSelector) {
      cleanup();
      return;
    }
    const domain = location.hostname.toLowerCase().replace(/^www\./, '');
    const rule = `${domain}##${currentSelector}`;
    currentTarget.style.setProperty('display', 'none', 'important');
    await onSaveRule(rule);
    cleanup();
  };

  const onClick = async (e: MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target && (target === host || host.contains(target))) return;
    e.preventDefault();
    e.stopImmediatePropagation();

    if (!currentTarget || !currentSelector) return;

    if (mode === 'zap') {
      currentTarget.remove();
      cleanup();
      return;
    }

    // Pick mode: lock selection and let user verify match count before saving
    locked = true;
    updatePreview(currentTarget, currentSelector);
    saveBtn.classList.remove('nyx-hidden');
    repickBtn.classList.remove('nyx-hidden');
    saveBtn.focus();
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      cleanup();
    } else if (e.key === 'Enter' && locked && mode === 'pick') {
      e.preventDefault();
      commitRule().catch(console.error);
    }
  };

  saveBtn.addEventListener('click', () => {
    commitRule().catch(console.error);
  });

  repickBtn.addEventListener('click', () => {
    locked = false;
    saveBtn.classList.add('nyx-hidden');
    repickBtn.classList.add('nyx-hidden');
  });

  cancelBtn.addEventListener('click', cleanup);
  document.addEventListener('mousemove', onMove, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('keydown', onKey, true);
}
