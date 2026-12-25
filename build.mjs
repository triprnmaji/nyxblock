import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const isWatch = process.argv.includes('--watch');
const isTest = process.argv.includes('--test');
const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');

/**
 * Generates an edgy, 4x4 supersampled (anti-aliased) Kinetic Crest + N-Slash PNG icon
 * purely with Node zlib (zero native deps). Matches the Obsidian / Warm Bone / Signal Crimson HUD.
 */
function generateShieldPng(size) {
  const width = size;
  const height = size;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  // Point-in-convex/simple polygon test (normalized coords [-1, 1])
  function inPoly(px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      const intersect =
        yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  // Outer chamfered tactical crest (matches NyxBlock cut-plate geometry)
  const outerCrest = [
    [-0.86, -0.92],
    [0.54, -0.92],
    [0.9, -0.56],
    [0.9, 0.24],
    [0.0, 0.94],
    [-0.54, 0.94],
    [-0.9, 0.58],
    [-0.9, -0.92],
  ];

  const innerCrest = [
    [-0.71, -0.77],
    [0.46, -0.77],
    [0.75, -0.48],
    [0.75, 0.18],
    [0.0, 0.77],
    [-0.46, 0.77],
    [-0.75, 0.48],
    [-0.75, -0.77],
  ];

  // Bold italicized angular "N" pillars (Warm Bone #F3F1EB)
  const nLeftPillar = [
    [-0.44, -0.48],
    [-0.22, -0.48],
    [-0.36, 0.46],
    [-0.58, 0.46],
  ];

  const nRightPillar = [
    [0.36, -0.48],
    [0.58, -0.48],
    [0.44, 0.46],
    [0.22, 0.46],
  ];

  // Diagonal Signal Crimson (#F0544F) kinetic katana slash cutting through the N & crest
  const crimsonSlash = [
    [-0.56, -0.64],
    [-0.26, -0.64],
    [0.58, 0.62],
    [0.28, 0.62],
  ];

  // Sharp top-right visor notch accent inside crest
  const topNotch = [
    [0.46, -0.77],
    [0.75, -0.48],
    [0.75, -0.64],
    [0.62, -0.77],
  ];

  const COL_BG = [15, 17, 20, 255];       // #0F1114 Matte Obsidian
  const COL_BONE = [243, 241, 235, 255];  // #F3F1EB Warm Bone
  const COL_RED = [240, 84, 79, 255];     // #F0544F Signal Crimson
  const COL_DARK = [26, 30, 36, 255];     // #1A1E24 Subtle bevel shadow

  function sample(nx, ny) {
    if (!inPoly(nx, ny, outerCrest)) {
      // Allow crimson slash tip to slightly break silhouette on top-left & bottom-right for edgy punch
      if (inPoly(nx, ny, crimsonSlash)) return COL_RED;
      return [0, 0, 0, 0];
    }

    // Crimson blade cuts cleanly across the emblem
    if (inPoly(nx, ny, crimsonSlash)) {
      return COL_RED;
    }

    if (!inPoly(nx, ny, innerCrest)) {
      // Lower-right edge slightly darker for crisp cel depth
      if (nx + ny > 0.35) return [196, 200, 208, 255];
      return COL_BONE;
    }

    if (inPoly(nx, ny, topNotch)) {
      return COL_RED;
    }

    if (inPoly(nx, ny, nLeftPillar) || inPoly(nx, ny, nRightPillar)) {
      return COL_BONE;
    }

    // Diagonal two-tone cel split inside obsidian core (zero gradient)
    return ny > nx * 0.65 + 0.15 ? COL_DARK : COL_BG;
  }

  const SS = 4; // 4x4 MSAA supersampling
  const invTotal = 1 / (SS * SS);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          const nx = (px / width) * 2 - 1;
          const ny = (py / height) * 2 - 1;
          const c = sample(nx, ny);
          const alpha = c[3] / 255;
          r += c[0] * alpha;
          g += c[1] * alpha;
          b += c[2] * alpha;
          a += alpha;
        }
      }
      const pxIdx = rowStart + 1 + x * 4;
      const outA = a * invTotal;
      if (outA <= 0.001) {
        raw[pxIdx] = 0;
        raw[pxIdx + 1] = 0;
        raw[pxIdx + 2] = 0;
        raw[pxIdx + 3] = 0;
      } else {
        raw[pxIdx] = Math.round(r / a);
        raw[pxIdx + 1] = Math.round(g / a);
        raw[pxIdx + 2] = Math.round(b / a);
        raw[pxIdx + 3] = Math.round(outA * 255);
      }
    }
  }

  function crc32(buf) {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc ^= buf[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function chunk(type, data) {
    const typeBuf = Buffer.from(type, 'ascii');
    const lenBuf = Buffer.alloc(4);
    lenBuf.writeUInt32BE(data.length, 0);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
    return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function copyDirSync(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

function prepareStaticAssets() {
  fs.mkdirSync(distDir, { recursive: true });
  copyDirSync(path.join(rootDir, 'public'), distDir);
  copyDirSync(path.join(rootDir, 'rules'), path.join(distDir, 'rules'));

  const uiSrc = path.join(rootDir, 'src', 'ui');
  const uiDest = path.join(distDir, 'ui');
  fs.mkdirSync(uiDest, { recursive: true });
  for (const file of fs.readdirSync(uiSrc)) {
    if (file.endsWith('.html') || file.endsWith('.css')) {
      fs.copyFileSync(path.join(uiSrc, file), path.join(uiDest, file));
    }
  }

  const iconsDir = path.join(distDir, 'icons');
  fs.mkdirSync(iconsDir, { recursive: true });
  for (const size of [16, 48, 128]) {
    fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), generateShieldPng(size));
  }

  const resDir = path.join(distDir, 'resources');
  fs.mkdirSync(resDir, { recursive: true });
  // 1x1 transparent GIF surrogate
  fs.writeFileSync(
    path.join(resDir, '1x1.gif'),
    Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
  );
}

async function runTests() {
  const testOutDir = path.join(rootDir, '.tmp-test');
  const testsDir = path.join(rootDir, 'tests');
  fs.mkdirSync(testOutDir, { recursive: true });
  try {
    const testFiles = fs
      .readdirSync(testsDir)
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => path.join(testsDir, f));

    await esbuild.build({
      entryPoints: testFiles,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      outdir: testOutDir,
      outExtension: { '.js': '.mjs' },
    });

    const builtFiles = fs
      .readdirSync(testOutDir)
      .filter((f) => f.endsWith('.mjs'))
      .map((f) => path.join(testOutDir, f));

    execFileSync(process.execPath, ['--test', ...builtFiles], {
      stdio: 'inherit',
    });
  } finally {
    fs.rmSync(testOutDir, { recursive: true, force: true });
  }
}

async function buildExtension() {
  prepareStaticAssets();

  const common = {
    bundle: true,
    minify: !isWatch,
    sourcemap: isWatch ? 'inline' : false,
    target: ['chrome128'],
    logLevel: 'info',
  };

  const entryPoints = {
    'background/service-worker': path.join(rootDir, 'src', 'background', 'service-worker.ts'),
    'content/cosmetic-engine': path.join(rootDir, 'src', 'content', 'cosmetic-engine.ts'),
    'content/main-shield': path.join(rootDir, 'src', 'content', 'main-shield.ts'),
    'ui/popup': path.join(rootDir, 'src', 'ui', 'popup.ts'),
    'ui/logger': path.join(rootDir, 'src', 'ui', 'logger.ts'),
    'ui/options': path.join(rootDir, 'src', 'ui', 'options.ts'),
  };

  if (isWatch) {
    const ctx = await esbuild.context({
      ...common,
      entryPoints,
      format: 'iife',
      outdir: distDir,
    });
    await ctx.watch();
    console.log('Watching for changes...');
  } else {
    await esbuild.build({
      ...common,
      entryPoints,
      format: 'iife',
      outdir: distDir,
    });
  }
}

if (isTest) {
  await runTests();
} else {
  await buildExtension();
}
