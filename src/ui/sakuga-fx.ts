/**
 * Sakuga VFX Engine for NyxBlock UI
 * Adapted from triprnmaji/design-refs (components/agent-skills/sakuga-vfx/core.js).
 * Plain at rest. Crisp spring physics + flat two-tone cel effects on interaction.
 * Respects prefers-reduced-motion: reduce (state changes immediately, VFX skipped).
 */

const TAU = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const rnd = (a = 1, b?: number): number =>
  b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const out = (t: number): number => 1 - (1 - t) ** 3;
const inn = (t: number): number => t * t * t;
const back = (t: number): number =>
  1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2;

export interface SakugaPalette {
  fill: string;
  shade: string;
  line: string;
  accent: string;
  ok: string;
  amber: string;
  sfx: [string, string];
}

// Tuned to NyxBlock's kinetic matte obsidian + warm bone + signal crimson / mint palette
export const PALETTE: SakugaPalette = {
  fill: '#f3f1eb',
  shade: '#2b303a',
  line: '#0f1114',
  accent: '#f0544f',
  ok: '#50cfa0',
  amber: '#f2b33d',
  sfx: ['#f3f1eb', '#0f1114'],
};

export class Spring {
  x: number;
  v = 0;
  to: number;
  k: number;
  d: number;

  constructor(x = 0, k = 320, d = 20) {
    this.x = x;
    this.to = x;
    this.k = k;
    this.d = d;
  }

  step(dt: number): number {
    if (!(dt > 0)) return this.x;
    const steps = Math.ceil(dt / 0.008);
    const h = dt / steps;
    for (let n = steps; n--; ) {
      this.v += (-this.k * (this.x - this.to) - this.d * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

interface EffectItem {
  t: number;
  life: number;
  dead?: boolean;
  draw: (k: number, t: number, dt: number) => void;
}

const reduceQuery =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
let calm = Boolean(reduceQuery?.matches);
reduceQuery?.addEventListener?.('change', (e) => {
  calm = e.matches;
});

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let dpr = 1;
let live: EffectItem[] = [];
let dirty = false;

let now = 0;
let lastMs = 0;
let running = false;
const frameListeners = new Set<(dt: number) => void>();
const timers: Array<{ at: number; fn: () => void }> = [];

function resizeCanvas(): void {
  if (!canvas) return;
  dpr = Math.min(2.5, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}

function ensureCanvas(): void {
  if (canvas || !document.body) return;
  canvas = document.createElement('canvas');
  canvas.className = 'sakuga-fx';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  ctx = canvas.getContext('2d');
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas, { passive: true });
}

function startLoop(): void {
  if (running) return;
  running = true;
  lastMs = performance.now();
  requestAnimationFrame(loop);
}

function tickEffects(dt: number): void {
  if (!canvas || !ctx || (!live.length && !dirty)) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
  ctx.translate(-window.scrollX, -window.scrollY);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  live = live.filter((p) => !p.dead && (p.t += dt) < p.life);
  for (const p of live) {
    ctx.save();
    p.draw(p.t / p.life, p.t, dt);
    ctx.restore();
  }
  dirty = live.length > 0;
}

function loop(ms: number): void {
  if (!running) return;
  const dt = clamp((ms - lastMs) / 1000, 0, 0.034);
  lastMs = ms;
  now += dt;

  if (timers.length) {
    const due = timers.filter((q) => q.at <= now).sort((a, b) => a.at - b.at);
    for (const q of due) {
      const idx = timers.indexOf(q);
      if (idx >= 0) timers.splice(idx, 1);
      q.fn();
    }
  }

  for (const fn of frameListeners) fn(dt);
  tickEffects(dt);

  if (!frameListeners.size && !timers.length && !live.length && !dirty) {
    running = false;
    return;
  }
  requestAnimationFrame(loop);
}

function addEffect(life: number, draw: (k: number, t: number, dt: number) => void): EffectItem {
  const item: EffectItem = { t: 0, life, draw };
  if (!calm) {
    ensureCanvas();
    live.push(item);
    startLoop();
  }
  return item;
}

export function later(ms: number, fn: () => void): void {
  if (calm) return;
  timers.push({ at: now + ms / 1000, fn });
  startLoop();
}

export function at(el: Element, fx = 0.5, fy = 0.5): { x: number; y: number; w: number; h: number } {
  const b = el.getBoundingClientRect();
  return {
    x: b.left + window.scrollX + b.width * fx,
    y: b.top + window.scrollY + b.height * fy,
    w: b.width,
    h: b.height,
  };
}

function drawShape(path: Path2D, lw = 1.4, off = 2.5, fill = PALETTE.fill): void {
  if (!ctx) return;
  ctx.save();
  ctx.lineWidth = lw * 2;
  ctx.strokeStyle = PALETTE.line;
  ctx.stroke(path);
  ctx.restore();
  ctx.save();
  ctx.clip(path);
  ctx.fillStyle = PALETTE.shade;
  ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
  ctx.translate(-off * 0.7, -off);
  ctx.fillStyle = fill;
  ctx.fill(path);
  ctx.restore();
}

function drawBlob(
  circles: Array<[number, number, number]>,
  lw = 1.4,
  opts: { lx?: number; deep?: number } = {},
): void {
  if (!ctx) return;
  const { lx = -1, deep = 1 } = opts;
  const u = new Path2D();
  for (const [x, y, r] of circles) {
    if (r > 0.3) {
      u.moveTo(x + r, y);
      u.arc(x, y, r, 0, TAU);
    }
  }
  ctx.save();
  ctx.lineWidth = lw * 2;
  ctx.strokeStyle = PALETTE.line;
  ctx.stroke(u);
  ctx.restore();
  ctx.save();
  ctx.clip(u);
  ctx.fillStyle = PALETTE.shade;
  ctx.fillRect(-1e4, -1e4, 2e4, 2e4);
  const r = circles[0] ? circles[0][2] : 8;
  ctx.save();
  ctx.translate(lx * r * 0.2 * deep, -r * 0.26 * deep);
  ctx.fillStyle = PALETTE.fill;
  ctx.fill(u);
  ctx.restore();
  ctx.restore();
}

export function puff(
  x: number,
  y: number,
  opts: { n?: number; size?: number; vx?: number; vy?: number; life?: number; spread?: number } = {},
): void {
  const { n = 4, size = 8, vx = 0, vy = -14, life = 0.42, spread = 0.9 } = opts;
  const lobes = Array.from({ length: n }, (_, i) => ({
    a: (i / n) * TAU + rnd(0.6),
    d: rnd(0.25, 0.85) * size * spread,
    r: rnd(0.55, 1) * size,
    ph: rnd(TAU),
    sp: rnd(0.6, 1.25),
  }));
  lobes.unshift({ a: 0, d: 0, r: size, ph: 0, sp: 1 });
  addEffect(life, (k, t) => {
    const grow = back(clamp(t / 0.18));
    const die = 1 - inn(clamp((k - 0.52) / 0.48));
    const px = x + vx * out(k) * life;
    const py = y + vy * out(k) * life;
    drawBlob(
      lobes.map((l) => [
        px + Math.cos(l.a + t * 0.9 * l.sp) * l.d * (0.5 + out(k) * 0.85),
        py + Math.sin(l.a + t * 0.9 * l.sp) * l.d * (0.5 + out(k) * 0.85) - out(k) * 4 * l.sp,
        l.r * grow * die * (1 + Math.sin(t * 9 + l.ph) * 0.04),
      ]),
      1.3,
      { lx: 0.45, deep: 1.3 },
    );
  });
}

export function burst(
  x: number,
  y: number,
  opts: { r?: number; spikes?: number; life?: number; accent?: string } = {},
): void {
  const { r = 36, spikes = 11, life = 0.36, accent = PALETTE.accent } = opts;
  const j = Array.from({ length: spikes * 2 }, (_, i) =>
    i % 2 ? rnd(0.36, 0.5) : rnd(0.76, 1.12),
  );
  const rot = rnd(TAU);
  const pins = Array.from({ length: 8 }, (_, i) => ({
    a: (i / 8) * TAU + rnd(0.45),
    l: rnd(1.22, 1.7),
    w: rnd(0.03, 0.055),
  }));
  const star = (R: number, turn: number, inner = 1): Path2D => {
    const p = new Path2D();
    j.forEach((m, i) => {
      const a = rot + turn + (i / j.length) * TAU;
      const rr = R * (i % 2 ? m * inner : m);
      if (i) p.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      else p.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    });
    p.closePath();
    return p;
  };
  addEffect(life, (k) => {
    if (!ctx) return;
    const R = r * out(clamp(k / 0.3));
    const hollow = 1 + inn(clamp((k - 0.35) / 0.65)) * 1.3;
    const r0 = R * 0.6 * Math.min(1.9, hollow);
    ctx.save();
    ctx.fillStyle = accent;
    ctx.beginPath();
    for (const n of pins) {
      const l = R * n.l;
      if (l <= r0) continue;
      ctx.moveTo(x + Math.cos(n.a - n.w) * r0, y + Math.sin(n.a - n.w) * r0);
      ctx.lineTo(x + Math.cos(n.a) * l, y + Math.sin(n.a) * l);
      ctx.lineTo(x + Math.cos(n.a + n.w) * r0, y + Math.sin(n.a + n.w) * r0);
    }
    ctx.fill();
    ctx.restore();

    const big = star(R * 1.14, 0.19, hollow);
    ctx.save();
    ctx.fillStyle = PALETTE.shade;
    ctx.fill(big);
    ctx.strokeStyle = PALETTE.line;
    ctx.lineWidth = 1.2;
    ctx.stroke(big);
    ctx.restore();
    drawShape(star(R * 0.84, 0, hollow), 1.3, 2.5);
  });
}

export function ring(
  x: number,
  y: number,
  opts: { rx?: number; ry?: number; life?: number; w?: number; col?: string } = {},
): void {
  const { rx = 56, ry = 18, life = 0.42, w = 5, col = PALETTE.fill } = opts;
  addEffect(life, (k) => {
    if (!ctx) return;
    const s = out(k);
    const lw = w * (1 - k);
    if (lw <= 0.3) return;
    ctx.beginPath();
    ctx.ellipse(x, y, rx * (0.3 + s), ry * (0.3 + s), -0.1, 0, TAU);
    ctx.strokeStyle = PALETTE.line;
    ctx.lineWidth = lw + 2.4;
    ctx.stroke();
    ctx.strokeStyle = col;
    ctx.lineWidth = lw;
    ctx.stroke();
  });
}

export function slash(
  x: number,
  y: number,
  opts: { len?: number; ang?: number; life?: number; thick?: number; col?: string } = {},
): void {
  const { len = 84, ang = -0.45, life = 0.36, thick = 11, col = PALETTE.accent } = opts;
  const R = len * 0.9;
  const cx = x - Math.cos(ang - Math.PI / 2) * R * 0.86;
  const cy = y - Math.sin(ang - Math.PI / 2) * R * 0.86;
  const a0 = ang - Math.PI / 2 - 0.6;
  const sweep = 1.2;

  addEffect(life, (k) => {
    if (!ctx) return;
    const head = out(clamp(k / 0.42));
    const tail = inn(clamp((k - 0.22) / 0.78));
    if (head - tail < 0.01) return;
    const cres = (T: number): Path2D => {
      const p = new Path2D();
      const N = 24;
      for (let i = 0; i <= N; i++) {
        const u = lerp(tail, head, i / N);
        const a = a0 + sweep * u;
        if (i) p.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
        else p.moveTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      }
      for (let i = N; i >= 0; i--) {
        const q = i / N;
        const u = lerp(tail, head, q);
        const a = a0 + sweep * u;
        const rr = R - T * Math.sin(q * Math.PI) ** 0.7;
        p.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      p.closePath();
      return p;
    };
    ctx.save();
    ctx.fillStyle = col;
    ctx.fill(cres(thick));
    ctx.restore();
    ctx.fillStyle = PALETTE.fill;
    ctx.fill(cres(thick * 0.42));
    ctx.strokeStyle = PALETTE.line;
    ctx.lineWidth = 1.2;
    ctx.stroke(cres(thick));
  });
}

export function lines(
  x: number,
  y: number,
  opts: { n?: number; dir?: number; len?: number; spread?: number; life?: number; col?: string } = {},
): void {
  const { n = 6, dir = 0, len = 48, spread = 24, life = 0.28, col = PALETTE.fill } = opts;
  for (let i = 0; i < n; i++) {
    const o = rnd(-spread, spread);
    const l = len * rnd(0.55, 1.25);
    const d = rnd(0, 0.22);
    const w = rnd(1.2, 2.6);
    addEffect(life, (k) => {
      if (!ctx) return;
      const kk = clamp((k - d) / (1 - d));
      if (kk <= 0) return;
      const a = out(kk);
      const b = inn(kk);
      const px = x - Math.sin(dir) * o;
      const py = y + Math.cos(dir) * o;
      ctx.strokeStyle = col;
      ctx.lineWidth = w * (1 - b);
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(dir) * l * b * 1.4, py + Math.sin(dir) * l * b * 1.4);
      ctx.lineTo(px + Math.cos(dir) * l * (0.2 + a * 1.2), py + Math.sin(dir) * l * (0.2 + a * 1.2));
      ctx.stroke();
    });
  }
}

export function ticks(
  x: number,
  y: number,
  opts: { n?: number; r?: number; len?: number; dir?: number; life?: number; fan?: number; col?: string } = {},
): void {
  const { n = 4, r = 16, len = 11, dir = -Math.PI / 2, life = 0.38, fan = 0.48, col = PALETTE.accent } = opts;
  addEffect(life, (k) => {
    if (!ctx) return;
    const a = out(clamp(k / 0.5));
    const b = inn(clamp((k - 0.4) / 0.6));
    ctx.save();
    ctx.fillStyle = col;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const an = dir + (i - (n - 1) / 2) * fan;
      const r0 = r + len * b * 1.25;
      const r1 = r + len * a * 1.25;
      const hw = 0.07 + 2.0 / (r1 + 8);
      if (r1 - r0 < 0.6) continue;
      ctx.moveTo(x + Math.cos(an) * r0, y + Math.sin(an) * r0);
      ctx.lineTo(x + Math.cos(an - hw) * r1, y + Math.sin(an - hw) * r1);
      ctx.lineTo(x + Math.cos(an + hw) * r1, y + Math.sin(an + hw) * r1);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  });
}

export function kira(
  x: number,
  y: number,
  opts: { r?: number; life?: number; col?: string; stroke?: string } = {},
): void {
  const { r = 9, life = 0.48, col = PALETTE.fill, stroke = PALETTE.accent } = opts;
  addEffect(life, (k, t) => {
    if (!ctx) return;
    const s = r * Math.sin(k * Math.PI) ** 0.6;
    const q = s * 0.16;
    const p = new Path2D();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(t * 3) * 0.2);
    p.moveTo(0, -s);
    p.quadraticCurveTo(q, -q, s * 0.7, 0);
    p.quadraticCurveTo(q, q, 0, s);
    p.quadraticCurveTo(-q, q, -s * 0.7, 0);
    p.quadraticCurveTo(-q, -q, 0, -s);
    ctx.save();
    ctx.fillStyle = col;
    ctx.fill(p);
    ctx.restore();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.8;
    ctx.stroke(p);
  });
}

// Authentic traced manga SFX paths from triprnmaji/design-refs sakuga-vfx/core.js
const WORDS: Record<'don' | 'kachi' | 'pon' | 'shu', [number, number, string]> = {
  don: [520, 297, 'M3 290C4 287 6 283 7 281C9 277 18 252 19 248C20 246 19 246 15 250C13 253 11 255 11 254C12 253 15 242 19 230C24 218 30 195 34 180C38 165 43 144 46 133C49 122 51 113 51 113C50 113 50 110 51 107C52 104 52 98 52 94C53 86 57 69 63 54C69 41 69 40 70 41C71 42 72 42 74 40L76 38L75 40C75 43 76 42 85 34C90 28 94 24 95 24C95 24 94 27 92 30C87 40 88 40 100 28C106 22 111 18 111 18C111 18 110 20 109 22C107 28 108 28 114 23C123 15 124 15 122 19C120 21 120 22 121 21C124 20 132 14 136 10C141 5 141 5 136 14C132 23 132 23 135 23C136 22 136 22 135 24C133 29 131 36 132 36C132 36 133 35 135 34C136 32 138 31 138 31C138 31 136 39 132 48C123 71 97 147 98 148C98 148 101 147 105 145C108 144 116 141 122 138C128 136 141 131 150 128C179 117 232 98 234 98C235 98 233 101 229 104C226 108 223 111 223 111C224 111 222 114 219 117C213 124 213 124 216 123C218 123 218 124 214 128C209 133 205 139 204 142C203 143 203 143 205 142C208 140 208 141 204 147C201 150 200 152 201 152C204 151 203 152 197 159C193 163 192 166 194 166C196 166 192 169 182 173C176 175 172 177 170 176C169 176 166 177 163 178C157 180 144 185 143 185C143 185 143 184 144 184C144 183 144 183 143 183C142 183 137 185 132 186C122 189 99 198 90 201L85 204L80 216C73 232 61 258 59 261C57 263 57 263 58 258L58 252L55 255C54 256 52 259 51 260C50 261 49 262 50 261C51 258 48 261 43 267C37 274 36 274 39 268C40 265 41 262 41 262C41 261 36 266 29 273C23 280 18 285 17 285C17 284 18 282 19 279C23 271 22 272 14 281C10 286 5 291 4 292L1 296L3 290ZM223 274C222 274 221 273 220 273C219 273 218 272 218 271C218 266 214 260 212 260C211 261 210 260 210 258C208 251 208 247 208 247C208 246 208 246 207 246C207 246 206 243 207 239C207 234 207 232 206 232C205 233 205 232 206 227C207 225 210 222 214 218C222 213 223 212 220 217C218 221 220 220 233 211C244 203 247 201 243 205C242 207 241 208 241 208C242 210 296 172 333 144C343 137 352 131 353 130C356 129 382 110 397 98C403 94 408 90 408 90C408 91 403 99 397 107C393 112 393 116 396 111C397 111 398 110 398 110C398 111 394 116 390 122C379 135 379 136 382 134C384 133 384 133 383 134C379 140 373 148 372 149C371 151 371 151 381 143C385 140 388 138 389 138C389 138 386 142 382 147C378 151 375 155 375 156C377 158 353 182 344 189C342 191 332 199 323 206C304 222 280 241 277 242C276 242 273 244 269 247C259 255 226 276 225 276C225 276 224 275 223 274ZM373 264C372 264 372 263 372 262C372 261 371 259 370 259C369 257 369 257 370 252C373 244 372 243 370 246C366 249 366 248 369 243C373 237 378 226 378 225C378 222 386 217 398 211C411 204 415 202 413 204C412 205 412 206 412 207C413 207 429 203 432 202C434 201 435 200 429 212C425 222 425 222 432 217C436 214 436 214 428 226C424 231 420 238 418 242L414 249L403 255C397 258 391 261 389 263C384 266 384 266 385 263C385 261 383 261 378 264C375 265 374 265 373 264ZM392 199C392 196 438 54 441 46C444 41 453 28 458 23C463 18 463 18 462 21C461 23 460 25 459 27L458 29L461 27C462 26 467 22 470 19C477 13 477 13 473 21C471 24 470 27 470 27C471 27 476 24 483 20C496 12 497 11 495 14C491 17 494 16 505 9C512 5 517 2 517 2C518 2 515 6 512 10C507 17 500 29 502 29C502 29 504 28 506 26C509 25 511 23 512 23C514 22 514 21 507 32C499 44 497 49 502 44C505 41 504 44 498 55C488 70 483 79 477 92C473 98 470 103 470 104C467 107 455 132 456 131C460 128 459 131 450 145C446 153 438 166 434 174C425 190 425 191 426 184L426 179L420 184C416 188 412 191 411 193C409 196 408 194 410 189C411 185 410 185 405 191C403 193 401 195 401 194C402 191 401 192 396 196C394 199 392 200 392 199ZM226 147C228 140 228 140 226 141C225 141 225 140 227 136C232 128 235 122 234 121C234 120 235 118 237 115C245 103 245 103 242 104C241 105 241 104 244 102C250 96 260 88 264 87C268 86 282 87 281 88C281 89 283 89 285 89C287 89 289 90 289 90C289 91 294 92 299 94C304 95 309 96 309 97C310 98 319 102 325 102C331 103 331 103 326 108C325 110 323 113 323 113C323 114 320 118 316 121C312 125 309 129 309 129C310 129 307 132 304 136L299 142L290 142C279 141 265 142 245 148C235 150 226 152 225 153L223 153L226 147ZM133 121C133 103 157 28 160 39C160 41 161 41 166 35C173 28 174 28 173 32C171 36 172 36 180 32C184 30 188 28 188 29C189 29 192 28 195 26C201 22 202 22 199 29C197 31 196 36 195 39C192 46 167 99 165 101C164 102 164 102 164 100C164 99 163 100 158 104C153 109 153 109 153 107L153 104L149 107C147 108 143 112 139 116C136 120 133 122 133 121ZM180 104C180 97 192 64 203 43C210 29 220 16 218 22L218 25L225 21C231 16 233 15 231 18C226 25 230 23 245 13C251 10 255 7 255 8C255 8 253 12 251 15C246 22 245 25 248 22C251 20 250 22 246 30C241 38 240 39 243 38C245 37 245 36 228 62C212 85 208 91 209 87C209 85 208 84 207 86C206 86 204 88 202 90L198 93L199 90C200 87 198 88 188 98C184 102 180 105 180 104Z'],
  kachi: [520, 295, 'M28 292C28 290 53 225 68 186C72 175 75 167 75 167C73 167 30 186 15 193C8 196 2 199 1 199C1 198 25 138 26 137C26 136 41 132 59 127C76 122 91 118 92 118C92 117 97 103 102 85C108 68 113 53 114 53C114 52 118 51 122 51C126 50 138 48 147 46C157 45 166 43 166 44C168 45 167 49 156 74C149 89 144 101 144 102C144 103 171 94 195 86C218 78 216 78 220 84C221 87 224 92 227 96L231 102L221 122C208 150 203 160 188 196C163 260 160 265 148 265C143 265 139 262 125 247C114 235 111 231 102 228C97 226 97 226 111 223C117 223 125 221 130 220L139 218L141 213C143 208 168 136 168 135C167 135 157 138 145 142L124 149L108 180C90 219 84 232 82 236C80 241 79 243 73 246C70 248 60 259 49 270C26 295 28 294 28 292ZM258 263C258 261 271 217 281 187C287 168 292 152 292 151C291 151 235 175 220 183C214 186 210 188 209 188C209 187 217 151 219 145C220 142 221 142 262 126C285 117 304 110 304 110C304 109 310 81 310 80C309 80 289 89 263 101C252 106 244 110 243 110C243 109 245 106 247 102C252 92 252 92 245 92C242 92 239 92 239 92C240 88 378 1 383 1C384 1 383 3 382 5C379 10 379 11 384 15C387 17 387 18 387 20C386 25 388 28 395 35L402 42L399 43C396 44 358 60 357 60C357 61 347 94 347 95C347 96 359 92 373 87C403 77 428 69 429 69C429 69 425 75 419 82C413 89 406 98 403 101C398 109 401 108 362 124C348 129 336 134 336 134C336 135 333 141 330 150C307 205 308 203 301 210C297 214 292 221 288 226C273 245 258 264 258 263ZM427 204C427 199 485 90 490 84C491 84 494 84 500 85C505 86 512 87 514 87C517 88 519 89 520 90C520 90 510 105 497 124L475 156L451 180C438 194 427 204 427 204ZM406 136C407 124 408 114 408 113C409 112 433 98 435 98C436 98 437 96 432 121L427 143L417 150C412 155 407 158 406 158C406 158 406 148 406 136ZM439 135C440 124 445 90 445 89C447 88 469 80 470 81C470 81 468 91 465 103L460 124L450 134C445 139 440 143 440 143C439 143 439 140 439 135Z'],
  pon: [520, 297, 'M323 296C302 290 292 271 300 254C305 244 313 239 330 234C383 222 420 197 456 149C473 126 477 123 490 123C502 123 515 131 518 142C527 165 495 216 452 248C410 280 348 303 323 296ZM154 295C141 292 137 288 134 273C132 265 125 222 120 190C116 160 116 163 113 164C112 164 99 168 85 172C41 186 32 187 19 183C4 179-3 162 2 147C10 127 29 118 84 107C96 104 107 102 107 101C107 101 106 98 105 94C99 74 97 61 101 53C107 40 128 29 147 29C169 29 177 40 177 73C177 83 177 88 178 88C179 88 185 86 193 84L207 81L204 76C191 56 197 29 217 14C242-4 271-4 289 15C314 42 302 84 266 96L260 98L260 105C259 125 245 133 191 145C180 148 180 147 182 159C186 175 192 223 194 242C197 276 193 286 175 293C169 295 157 296 154 295ZM42 292C26 286 21 269 27 246C35 221 50 196 62 189C69 185 86 185 93 189C109 197 110 213 97 249C85 281 74 292 55 293C48 293 44 293 42 292ZM240 251C227 246 218 234 203 204C192 183 192 175 203 165C220 149 242 154 266 178C284 196 288 209 282 227C276 243 253 256 240 251ZM366 172C350 167 309 151 303 147C289 136 289 116 303 100C316 85 333 83 360 94C389 106 404 122 404 138C404 160 386 177 366 172ZM256 63C268 57 270 40 258 34C244 26 226 43 234 56C238 64 248 67 256 63Z'],
  shu: [520, 266, 'M8 258C11 255 14 252 14 251C14 251 15 250 16 249C17 248 19 244 19 242C19 242 20 241 20 240C22 237 22 236 19 238C16 239 16 238 21 234C25 231 26 229 26 227C26 226 27 225 27 224C28 223 29 222 28 222C28 221 60 197 61 198C62 198 86 181 120 157C144 140 146 138 171 118C216 81 246 58 270 42C277 37 277 37 256 58C235 78 217 98 182 138C139 187 131 194 76 230C56 242 57 242 63 236C66 233 68 230 68 230C67 230 67 230 51 240C45 244 38 249 36 250L32 252L36 247L42 242L37 245C35 246 31 249 28 250C24 253 22 254 24 252C24 251 24 251 23 252C22 252 17 255 12 258L2 264L8 258ZM24 221C28 216 42 207 40 209C38 212 30 218 24 221L20 223L24 221ZM192 189C192 188 194 187 197 185C202 182 203 180 200 181C199 182 202 179 206 175C210 171 213 168 212 168C211 168 211 168 212 166C216 161 216 160 213 161C211 162 209 162 209 162C209 161 217 156 218 156C218 156 220 155 222 153C227 149 250 140 277 132C287 129 290 128 291 127C291 125 294 118 298 109C301 101 304 94 304 93C304 93 291 99 276 106C261 113 247 119 244 120L240 122L242 120C243 118 244 117 244 116C244 116 245 115 246 114C246 113 247 112 247 111C246 111 247 109 247 108C249 106 248 103 246 103C245 104 246 102 248 100C253 94 253 94 249 94C247 95 245 95 245 95C245 94 257 88 258 88C258 89 262 87 266 86C282 78 340 57 341 58C341 59 340 60 338 62C335 67 336 67 344 64C347 63 349 62 350 62C350 62 346 68 342 74C333 88 313 122 314 123C314 123 325 121 336 118C361 111 367 110 366 111C366 112 365 112 364 112C363 112 363 112 364 113C365 114 366 115 365 115C365 116 368 116 373 116L380 115L376 117C373 118 360 123 348 127C336 132 323 136 321 138C319 139 300 146 280 154C259 162 233 172 222 177C192 189 192 189 192 189ZM38 158C43 153 46 150 46 150C45 150 46 148 46 146C47 145 47 143 47 143C46 143 46 142 47 141C48 139 48 139 47 139C45 140 45 139 47 137L49 133L44 136L40 138L46 132C54 124 55 120 48 124C43 127 42 127 46 122C53 115 77 103 108 91C123 85 138 79 150 73C156 71 163 68 166 68C168 67 172 66 174 65C180 62 180 63 172 69C164 76 160 80 164 79C165 78 164 79 162 81C161 82 160 84 160 84C159 85 155 89 149 93C138 100 132 105 135 103C145 98 108 124 82 139C63 150 61 151 66 147C71 143 68 144 56 151C50 155 45 158 44 158C43 158 40 159 36 161L30 165L38 158ZM379 158C380 157 386 149 392 141C411 116 432 84 453 48C463 32 471 22 472 22C472 23 475 22 477 20C480 18 482 17 483 17C483 17 487 15 492 13C497 11 501 9 502 9C503 10 513 5 516 3C526-6 468 68 451 84C441 95 413 124 392 146C384 154 378 160 379 158ZM380 93C380 90 380 81 380 73C381 55 384 41 386 45C386 46 388 45 390 43C392 41 393 40 393 41C393 41 394 41 395 40C396 39 398 38 399 37C400 37 403 36 405 34C407 33 409 32 410 32C410 32 412 30 415 28C417 26 419 25 419 25C419 29 398 75 395 78C394 79 392 82 390 84C388 86 386 89 385 90C384 91 383 93 382 95C379 99 379 99 380 93ZM46 88C57 78 59 76 62 73C63 71 66 69 67 68C69 66 69 66 66 68C62 69 61 69 64 67C66 65 67 62 65 63C63 65 64 62 67 58L70 53L67 54C65 54 62 55 61 55C60 56 61 54 65 52C69 50 72 47 74 46C80 40 154 13 159 15C160 15 160 15 160 14C159 13 159 13 160 14C161 14 167 12 174 9C186 5 189 4 184 7C174 14 168 21 172 21C173 21 171 24 167 28C164 32 162 34 164 34C168 32 160 38 147 45C140 49 132 54 128 57C124 59 115 64 107 69C99 73 90 78 86 80C82 82 80 82 81 82C81 81 82 80 82 80C82 80 83 79 84 78C85 76 82 77 73 82C66 86 60 89 60 89C59 89 60 88 64 81C65 79 64 80 58 82C55 85 49 87 47 89L42 91L46 88ZM412 83C412 82 416 59 418 50C420 41 425 30 426 31C426 32 432 28 433 26C434 25 439 23 451 17C453 16 456 14 457 13C461 10 461 10 448 35C434 60 433 61 425 69C421 73 416 78 415 80C413 84 412 85 412 83Z'],
};

const wordPaths: Partial<Record<keyof typeof WORDS, { w: number; h: number; p: Path2D }>> = {};
const bakedWords = new Map<string, HTMLCanvasElement>();

function bakeWord(name: keyof typeof WORDS, fillCol: string, edgeCol: string): HTMLCanvasElement {
  const key = `${name}:${fillCol}:${edgeCol}`;
  const cached = bakedWords.get(key);
  if (cached) return cached;

  let shape = wordPaths[name];
  if (!shape) {
    const [w, h, d] = WORDS[name];
    shape = { w, h, p: new Path2D(d) };
    wordPaths[name] = shape;
  }

  const pad = 24;
  const e = shape.w * 0.036;
  const c = document.createElement('canvas');
  c.width = shape.w + pad * 2;
  c.height = shape.h + pad * 2;
  const x = c.getContext('2d')!;
  x.translate(pad, pad);
  x.lineJoin = 'round';
  x.strokeStyle = edgeCol;
  x.fillStyle = edgeCol;
  x.lineWidth = e * 2;
  x.stroke(shape.p);
  x.fill(shape.p);
  x.fillStyle = fillCol;
  x.fill(shape.p);

  bakedWords.set(key, c);
  return c;
}

export function sfx(
  name: keyof typeof WORDS,
  x: number,
  y: number,
  opts: { size?: number; rot?: number; life?: number; col?: string; edge?: string } = {},
): void {
  const { size = 56, rot = -0.14, life = 0.72, col = PALETTE.sfx[0], edge = PALETTE.sfx[1] } = opts;
  const s = new Spring(0.25, 520, 17);
  s.to = 1;
  let lastT = 0;
  const img = bakeWord(name, col, edge);
  const k0 = size / WORDS[name][0];

  addEffect(life, (k, t) => {
    if (!ctx) return;
    const sc = s.step(t - lastT) * (1 - inn(clamp((k - 0.8) / 0.2))) * k0;
    lastT = t;
    if (sc <= 0.002) return;
    ctx.translate(x + Math.sin(t * 28) * 0.7, y + Math.cos(t * 24) * 0.7);
    ctx.rotate(rot + Math.sin(t * 6) * 0.025);
    ctx.drawImage(img, (-img.width / 2) * sc, (-img.height / 2) * sc, img.width * sc, img.height * sc);
  });
}

/**
 * Attaches volume-preserving spring squash-and-stretch on pointer press/release.
 * Supports optional baseTransform (e.g. 'skewX(-9deg)') so slanted HUD blocks stay slanted.
 * Completely idle when untouched (zero CPU when at rest).
 */
export function attachSquash(
  el: HTMLElement,
  opts: { low?: number; k?: number; d?: number; wide?: number; baseTransform?: string } = {},
): { pop: (scale?: number) => void } {
  const { low = 0.86, k = 540, d = 17, wide = 0.45, baseTransform = '' } = opts;
  const sy = new Spring(1, k, d);
  const popSpring = new Spring(1, 360, 14);
  let active = false;
  const prefix = baseTransform ? `${baseTransform} ` : '';

  const stepFn = (dt: number): void => {
    const y = sy.step(dt);
    const p = popSpring.step(dt);
    const still =
      Math.abs(y - 1) < 0.001 &&
      Math.abs(sy.v) < 0.01 &&
      Math.abs(p - 1) < 0.001 &&
      Math.abs(popSpring.v) < 0.01;
    if (still) {
      el.style.transform = '';
      frameListeners.delete(stepFn);
      active = false;
      return;
    }
    const sx = (1 + (1 - y) * wide) * p;
    el.style.transform = `${prefix}scale(${sx.toFixed(4)}, ${(y * p).toFixed(4)})`;
  };

  const wake = (): void => {
    if (calm) return;
    if (!active) {
      active = true;
      frameListeners.add(stepFn);
      startLoop();
    }
  };

  el.addEventListener('pointerdown', () => {
    if ((el as HTMLButtonElement).disabled || calm) return;
    sy.to = low;
    wake();
  });

  const release = (): void => {
    if (sy.to !== 1) {
      sy.to = 1;
      wake();
    }
  };

  el.addEventListener('pointerup', release);
  el.addEventListener('pointerleave', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('blur', release);

  return {
    pop(scale = 1.09): void {
      if (calm) return;
      popSpring.x = scale;
      popSpring.to = 1;
      wake();
    },
  };
}

export function popElement(el: HTMLElement, fromScale = 0.88): void {
  if (calm) return;
  const s = new Spring(fromScale, 440, 15);
  s.to = 1;
  const stepFn = (dt: number): void => {
    const v = s.step(dt);
    if (Math.abs(v - 1) < 0.001 && Math.abs(s.v) < 0.01) {
      el.style.transform = '';
      frameListeners.delete(stepFn);
      return;
    }
    el.style.transform = `scale(${v.toFixed(4)})`;
  };
  frameListeners.add(stepFn);
  startLoop();
}
