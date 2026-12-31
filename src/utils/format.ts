import type { ImageItem } from '../types';

const VIDEO_FORMATS = new Set([
  'MP4',
  'M4V',
  'WEBM',
  'MOV',
  'OGV',
  'OGG',
  'MKV',
  'AVI',
]);

export function isVideoFormat(format: string): boolean {
  return VIDEO_FORMATS.has(format.toUpperCase());
}

export function isVideoItem(item: Pick<ImageItem, 'mediaType' | 'format'>): boolean {
  if (item.mediaType === 'video') return true;
  if (item.mediaType === 'image') return false;
  return isVideoFormat(item.format);
}

export function buildImageUrl(relativePath: string, version?: string): string {
  const encoded = relativePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  return version
    ? `./images/${encoded}?v=${encodeURIComponent(version)}`
    : `./images/${encoded}`;
}

export function formatDuration(seconds: number | null | undefined): string | null {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value >= 10 ? value.toFixed(1) : value.toFixed(2)} ${units[unitIndex]}`;
}

export function formatResolution(
  width: number | null,
  height: number | null,
): string {
  if (!width || !height) return 'Original';
  return `${width} × ${height}`;
}

export function formatMegapixels(
  width: number | null,
  height: number | null,
): string | null {
  if (!width || !height) return null;
  const mp = (width * height) / 1_000_000;
  if (mp < 0.1) return null;
  return `${mp >= 10 ? mp.toFixed(1) : mp.toFixed(2)} MP`;
}

export function formatAspectRatio(
  width: number | null,
  height: number | null,
): string | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(Math.round(width), Math.round(height));
  const rw = Math.round(width) / divisor;
  const rh = Math.round(height) / divisor;
  // Simplify awkward ratios like 1921:1080 into decimal form
  if (rw > 32 || rh > 32) {
    const ratio = width / height;
    return `${ratio >= 1 ? ratio.toFixed(2) : `1:${(1 / ratio).toFixed(2)}`}${ratio >= 1 ? ':1' : ''}`;
  }
  return `${rw}:${rh}`;
}

export function formatDate(isoString: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(isoString));
  } catch {
    return '';
  }
}

export function formatDateTime(isoString: string): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(isoString));
  } catch {
    return '';
  }
}

export type PageToken = number | 'ellipsis-start' | 'ellipsis-end';

export function getPageTokens(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }

  const tokens: PageToken[] = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) {
    tokens.push('ellipsis-start');
  }

  for (let p = left; p <= right; p += 1) {
    tokens.push(p);
  }

  if (right < totalPages - 1) {
    tokens.push('ellipsis-end');
  }

  tokens.push(totalPages);
  return tokens;
}

export function stripExtension(filename: string): string {
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex <= 0) return filename;
  return filename.slice(0, dotIndex);
}
