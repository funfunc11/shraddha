import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const imagesDir = path.join(root, 'images');
const distDir = path.join(root, 'dist');
const distImagesDir = path.join(distDir, 'images');

function fail(message) {
  console.error(`\n[verify-build] ERROR: ${message}\n`);
  process.exit(1);
}

function sha256(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

// 1. Verify required GitHub Pages output files exist
const requiredFiles = [
  'index.html',
  'images-manifest.json',
  '.nojekyll',
];

for (const file of requiredFiles) {
  const full = path.join(distDir, file);
  if (!fs.existsSync(full)) {
    fail(`Missing required build output: dist/${file}`);
  }
}

// 2. Verify index.html uses relative asset URLs (safe for GitHub Pages subpaths)
const indexHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
if (/\b(?:src|href)=["']\/(?!\/)/.test(indexHtml)) {
  fail(
    'dist/index.html contains a root-relative asset URL (/...). Check vite.config.ts base setting.',
  );
}

// 3. Parse manifest and verify every listed image matches source byte-for-byte
const manifestPath = path.join(distDir, 'images-manifest.json');
let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
} catch (err) {
  fail(`Invalid dist/images-manifest.json: ${err.message}`);
}

if (!Array.isArray(manifest.images)) {
  fail('dist/images-manifest.json is missing the "images" array.');
}

let verifiedCount = 0;
let totalBytes = 0;

for (const item of manifest.images) {
  const srcPath = path.join(imagesDir, item.relativePath);
  const outPath = path.join(distImagesDir, item.relativePath);

  if (!fs.existsSync(srcPath)) {
    fail(`Manifest lists missing source file: images/${item.relativePath}`);
  }
  if (!fs.existsSync(outPath)) {
    fail(`Image was not copied to build output: dist/images/${item.relativePath}`);
  }

  const srcStat = fs.statSync(srcPath);
  const outStat = fs.statSync(outPath);

  if (srcStat.size !== outStat.size || sha256(srcPath) !== sha256(outPath)) {
    fail(
      `Quality/integrity check failed: dist/images/${item.relativePath} does not match source byte-for-byte.`,
    );
  }

  verifiedCount += 1;
  totalBytes += outStat.size;
}

const mb = (totalBytes / (1024 * 1024)).toFixed(2);
console.log(
  `[verify-build] OK — ${verifiedCount} media file(s) (${mb} MB) verified byte-for-byte.`,
);
console.log(
  '[verify-build] OK — dist/index.html (relative paths), dist/images-manifest.json, and dist/.nojekyll present.',
);
