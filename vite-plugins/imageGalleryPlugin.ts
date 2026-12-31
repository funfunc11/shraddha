import fs from 'node:fs';
import path from 'node:path';
import type { Plugin, ViteDevServer } from 'vite';

export interface ScannedImage {
  id: string;
  name: string;
  relativePath: string;
  folder: string;
  format: string;
  mediaType?: 'image' | 'video';
  size: number;
  width: number | null;
  height: number | null;
  duration?: number | null;
  modifiedAt: string;
  animated?: boolean;
}

export interface ImageManifest {
  generatedAt: string;
  totalCount: number;
  totalBytes: number;
  images: ScannedImage[];
}

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.jfif',
  '.png',
  '.webp',
  '.avif',
  '.gif',
  '.svg',
  '.bmp',
  '.ico',
  '.tif',
  '.tiff',
]);

const VIDEO_EXTENSIONS = new Set([
  '.mp4',
  '.m4v',
  '.webm',
  '.mov',
  '.ogv',
  '.ogg',
  '.mkv',
  '.avi',
]);

const MIME_TYPES: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
};

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/**
 * Lightweight pure-Node dimension parser for common image formats.
 * Never decodes, re-encodes, or alters image bytes.
 */
function readImageDimensions(
  filePath: string,
  ext: string,
): { width: number | null; height: number | null } {
  try {
    if (ext === '.svg') {
      const content = fs.readFileSync(filePath, 'utf8').slice(0, 4096);
      const viewBoxMatch = content.match(
        /viewBox\s*=\s*["']\s*[\d.eE+-]+[\s,]+[\d.eE+-]+[\s,]+([\d.eE+-]+)[\s,]+([\d.eE+-]+)\s*["']/i,
      );
      if (viewBoxMatch) {
        const w = Math.round(Number(viewBoxMatch[1]));
        const h = Math.round(Number(viewBoxMatch[2]));
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      const wMatch = content.match(/\bwidth\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
      const hMatch = content.match(/\bheight\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
      if (wMatch && hMatch) {
        const w = Math.round(Number(wMatch[1]));
        const h = Math.round(Number(hMatch[1]));
        if (w > 0 && h > 0) return { width: w, height: h };
      }
      return { width: null, height: null };
    }

    const fd = fs.openSync(filePath, 'r');
    try {
      const header = Buffer.alloc(65536);
      const bytesRead = fs.readSync(fd, header, 0, header.length, 0);
      const buf = header.subarray(0, bytesRead);

      // PNG: signature + IHDR
      if (
        buf.length >= 24 &&
        buf[0] === 0x89 &&
        buf[1] === 0x50 &&
        buf[2] === 0x4e &&
        buf[3] === 0x47
      ) {
        return {
          width: buf.readUInt32BE(16),
          height: buf.readUInt32BE(20),
        };
      }

      // GIF
      if (
        buf.length >= 10 &&
        buf.toString('ascii', 0, 3) === 'GIF'
      ) {
        return {
          width: buf.readUInt16LE(6),
          height: buf.readUInt16LE(8),
        };
      }

      // BMP
      if (buf.length >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
        return {
          width: Math.abs(buf.readInt32LE(18)),
          height: Math.abs(buf.readInt32LE(22)),
        };
      }

      // WebP (VP8, VP8L, VP8X)
      if (
        buf.length >= 30 &&
        buf.toString('ascii', 0, 4) === 'RIFF' &&
        buf.toString('ascii', 8, 12) === 'WEBP'
      ) {
        const chunk = buf.toString('ascii', 12, 16);
        if (chunk === 'VP8X' && buf.length >= 30) {
          return {
            width: 1 + buf.readUIntLE(24, 3),
            height: 1 + buf.readUIntLE(27, 3),
          };
        }
        if (chunk === 'VP8 ' && buf.length >= 30) {
          return {
            width: buf.readUInt16LE(26) & 0x3fff,
            height: buf.readUInt16LE(28) & 0x3fff,
          };
        }
        if (chunk === 'VP8L' && buf.length >= 25) {
          const bits = buf.readUInt32LE(21);
          return {
            width: (bits & 0x3fff) + 1,
            height: ((bits >> 14) & 0x3fff) + 1,
          };
        }
      }

      // JPEG: scan SOF markers
      if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8) {
        let offset = 2;
        while (offset + 9 < buf.length) {
          if (buf[offset] !== 0xff) {
            offset += 1;
            continue;
          }
          // Skip padding FF bytes
          while (offset < buf.length && buf[offset] === 0xff) {
            offset += 1;
          }
          if (offset >= buf.length) break;
          const marker = buf[offset];
          offset += 1;

          // Markers without length payload
          if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
            continue;
          }
          if (offset + 2 > buf.length) break;
          const segmentLength = buf.readUInt16BE(offset);
          if (segmentLength < 2) break;

          const isSof =
            (marker >= 0xc0 && marker <= 0xc3) ||
            (marker >= 0xc5 && marker <= 0xc7) ||
            (marker >= 0xc9 && marker <= 0xcb) ||
            (marker >= 0xcd && marker <= 0xcf);
          if (isSof && offset + 7 < buf.length) {
            return {
              height: buf.readUInt16BE(offset + 3),
              width: buf.readUInt16BE(offset + 5),
            };
          }
          offset += segmentLength;
        }
      }
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    // Gracefully fall back; browser will populate naturalWidth/naturalHeight on load.
  }
  return { width: null, height: null };
}

/**
 * Lightweight GIF block walker to detect whether a GIF has more than one frame.
 * Stops as soon as a second image descriptor (0x2C) is found.
 */
function isAnimatedGif(filePath: string): boolean {
  try {
    const data = fs.readFileSync(filePath);
    if (data.length < 14) return false;
    const header = data.toString('ascii', 0, 6);
    if (header !== 'GIF87a' && header !== 'GIF89a') return false;

    let offset = 6;
    const packed = data[offset + 4];
    offset += 7; // Logical Screen Descriptor
    if (packed & 0x80) {
      offset += 3 * (1 << ((packed & 0x07) + 1)); // Global Color Table
    }

    let frames = 0;
    const skipSubBlocks = () => {
      while (offset < data.length) {
        const blockSize = data[offset];
        offset += 1;
        if (blockSize === 0) return;
        offset += blockSize;
      }
    };

    while (offset < data.length) {
      const introducer = data[offset];
      offset += 1;

      if (introducer === 0x3b) {
        // Trailer
        break;
      }
      if (introducer === 0x21) {
        // Extension block
        if (offset >= data.length) break;
        offset += 1; // Extension label
        skipSubBlocks();
        continue;
      }
      if (introducer === 0x2c) {
        // Image Descriptor
        frames += 1;
        if (frames >= 2) return true;
        if (offset + 9 > data.length) break;
        const localPacked = data[offset + 8];
        offset += 9;
        if (localPacked & 0x80) {
          offset += 3 * (1 << ((localPacked & 0x07) + 1)); // Local Color Table
        }
        if (offset >= data.length) break;
        offset += 1; // LZW minimum code size
        skipSubBlocks();
        continue;
      }
      // Unknown/corrupt byte; stop gracefully
      break;
    }
  } catch {
    // Gracefully fall back if file cannot be read
  }
  return false;
}

function walkImages(rootDir: string, currentDir: string, results: ScannedImage[]): void {
  if (!fs.existsSync(currentDir)) return;

  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;

    const fullPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      walkImages(rootDir, fullPath, results);
      continue;
    }

    if (!entry.isFile()) continue;

    const ext = path.extname(entry.name).toLowerCase();
    const isVideo = VIDEO_EXTENSIONS.has(ext);
    if (!IMAGE_EXTENSIONS.has(ext) && !isVideo) continue;

    const stats = fs.statSync(fullPath);
    const relativePath = path
      .relative(rootDir, fullPath)
      .split(path.sep)
      .join('/');
    const folder = path.dirname(relativePath).replace(/\\/g, '/');
    const { width, height } = isVideo
      ? { width: null, height: null }
      : readImageDimensions(fullPath, ext);
    const animated = !isVideo && ext === '.gif' ? isAnimatedGif(fullPath) : undefined;

    results.push({
      id: relativePath,
      name: entry.name,
      relativePath,
      folder: folder === '.' ? '' : folder,
      format: ext.replace(/^\./, '').toUpperCase(),
      mediaType: isVideo ? 'video' : 'image',
      size: stats.size,
      width,
      height,
      modifiedAt: stats.mtime.toISOString(),
      ...(animated !== undefined ? { animated } : {}),
    });
  }
}

function buildManifest(imagesDir: string): ImageManifest {
  const images: ScannedImage[] = [];
  walkImages(imagesDir, imagesDir, images);
  images.sort((a, b) => naturalCollator.compare(a.relativePath, b.relativePath));

  const totalBytes = images.reduce((sum, img) => sum + img.size, 0);

  return {
    generatedAt: new Date().toISOString(),
    totalCount: images.length,
    totalBytes,
    images,
  };
}

function copyImagesVerbatim(imagesDir: string, outDir: string, images: ScannedImage[]): void {
  for (const img of images) {
    const src = path.join(imagesDir, img.relativePath);
    const dest = path.join(outDir, 'images', img.relativePath);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    // Copy exact original bytes with zero compression or transformation.
    fs.copyFileSync(src, dest);
  }
}

function isPathInside(parent: string, target: string): boolean {
  const resolvedParent = path.resolve(parent);
  const resolvedTarget = path.resolve(target);
  return (
    resolvedTarget === resolvedParent ||
    resolvedTarget.startsWith(resolvedParent + path.sep)
  );
}

/**
 * Vite plugin that scans the project's `images/` folder, generates
 * `images-manifest.json`, serves original files verbatim in dev (with HMR
 * on file changes), and copies them byte-for-byte into `dist/images/` on build.
 */
export function imageGalleryPlugin(folderName = 'images'): Plugin {
  let root = process.cwd();
  let outDir = 'dist';

  const getImagesDir = () => path.resolve(root, folderName);

  return {
    name: 'vite-plugin-image-gallery',

    configResolved(config) {
      root = config.root;
      outDir = path.resolve(root, config.build.outDir);
    },

    configureServer(server: ViteDevServer) {
      const imagesDir = getImagesDir();

      server.middlewares.use((req, res, next) => {
        if (!req.url) return next();

        const rawPath = req.url.split('?')[0];

        if (rawPath === '/images-manifest.json') {
          const manifest = buildManifest(imagesDir);
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(JSON.stringify(manifest));
          return;
        }

        if (rawPath.startsWith('/images/')) {
          const relEncoded = rawPath.slice('/images/'.length);
          let relDecoded: string;
          try {
            relDecoded = relEncoded
              .split('/')
              .map((segment) => decodeURIComponent(segment))
              .join(path.sep);
          } catch {
            res.statusCode = 400;
            res.end('Bad Request');
            return;
          }

          const filePath = path.resolve(imagesDir, relDecoded);
          if (!isPathInside(imagesDir, filePath)) {
            res.statusCode = 403;
            res.end('Forbidden');
            return;
          }

          if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
            const stat = fs.statSync(filePath);
            const totalSize = stat.size;
            const ext = path.extname(filePath).toLowerCase();
            res.setHeader(
              'Content-Type',
              MIME_TYPES[ext] ?? 'application/octet-stream',
            );
            res.setHeader('Cache-Control', 'no-cache');
            res.setHeader('Accept-Ranges', 'bytes');

            const rangeHeader = req.headers.range;
            if (rangeHeader) {
              const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
              if (!match) {
                res.statusCode = 416;
                res.setHeader('Content-Range', `bytes */${totalSize}`);
                res.end();
                return;
              }

              const startStr = match[1];
              const endStr = match[2];
              let start: number;
              let end: number;

              if (startStr === '' && endStr !== '') {
                const suffixLength = Number.parseInt(endStr, 10);
                start = Math.max(0, totalSize - suffixLength);
                end = totalSize - 1;
              } else {
                start = startStr ? Number.parseInt(startStr, 10) : 0;
                end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;
              }

              if (
                Number.isNaN(start) ||
                Number.isNaN(end) ||
                start < 0 ||
                end < start ||
                start >= totalSize
              ) {
                res.statusCode = 416;
                res.setHeader('Content-Range', `bytes */${totalSize}`);
                res.end();
                return;
              }

              end = Math.min(end, totalSize - 1);
              res.statusCode = 206;
              res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
              res.setHeader('Content-Length', String(end - start + 1));
              fs.createReadStream(filePath, { start, end }).pipe(res);
              return;
            }

            res.setHeader('Content-Length', String(totalSize));
            fs.createReadStream(filePath).pipe(res);
            return;
          }

          res.statusCode = 404;
          res.end('Media not found');
          return;
        }

        next();
      });

      // Live-reload gallery whenever images are added, replaced, or deleted.
      if (!fs.existsSync(imagesDir)) {
        fs.mkdirSync(imagesDir, { recursive: true });
      }
      server.watcher.add(imagesDir);

      let reloadTimer: ReturnType<typeof setTimeout> | null = null;
      const handleFsChange = (changedPath: string) => {
        if (!isPathInside(imagesDir, changedPath)) return;
        if (reloadTimer) clearTimeout(reloadTimer);
        reloadTimer = setTimeout(() => {
          server.ws.send({ type: 'full-reload' });
        }, 120);
      };

      server.watcher.on('add', handleFsChange);
      server.watcher.on('unlink', handleFsChange);
      server.watcher.on('change', handleFsChange);
    },

    buildStart() {
      const imagesDir = getImagesDir();
      const manifest = buildManifest(imagesDir);
      this.emitFile({
        type: 'asset',
        fileName: 'images-manifest.json',
        source: JSON.stringify(manifest, null, 2),
      });
    },

    closeBundle() {
      const imagesDir = getImagesDir();
      const manifest = buildManifest(imagesDir);
      copyImagesVerbatim(imagesDir, outDir, manifest.images);
    },
  };
}
