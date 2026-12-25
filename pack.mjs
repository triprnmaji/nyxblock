import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

const rootDir = process.cwd();
const distDir = path.join(rootDir, 'dist');
const releaseDir = path.join(rootDir, 'release');
const stageDir = path.join(rootDir, '.tmp-pack-stage');

// 1. Fresh build first
execFileSync(process.execPath, [path.join(rootDir, 'build.mjs')], { stdio: 'inherit' });

const manifest = JSON.parse(fs.readFileSync(path.join(distDir, 'manifest.json'), 'utf8'));
const version = manifest.version || '1.0.0';
const baseName = `nyxblock-v${version}`;

// 2. Stage clean copy of dist/ WITHOUT Chrome-generated _metadata or dotfiles
fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });
fs.mkdirSync(releaseDir, { recursive: true });

function copyClean(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (entry.name === '_metadata' || entry.name.startsWith('.')) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyClean(s, d);
    } else {
      fs.copyFileSync(s, d);
    }
  }
}

copyClean(distDir, stageDir);

// 3. Build portable .zip (clean root with manifest.json at top level, includes Live Logger for Developer Mode)
const zipOut = path.join(releaseDir, `${baseName}.zip`);
fs.rmSync(zipOut, { force: true });
if (process.platform === 'win32') {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-Command',
      `Compress-Archive -Path '${stageDir}\\*' -DestinationPath '${zipOut}' -CompressionLevel Optimal -Force`,
    ],
    { stdio: 'inherit' },
  );
} else {
  execFileSync('zip', ['-r', '-q', zipOut, '.'], { cwd: stageDir, stdio: 'inherit' });
}

// 4. Cleanup staging directory
fs.rmSync(stageDir, { recursive: true, force: true });

// 5. Report output
const buf = fs.readFileSync(zipOut);
const sha = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
console.log('\n=== NyxBlock Release Artifact ===');
console.log(`- ${path.basename(zipOut)}: ${(buf.length / 1024).toFixed(1)} KB (sha256:${sha})`);
