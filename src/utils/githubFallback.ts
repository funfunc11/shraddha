import type { ImageItem } from '../types';

const IMAGE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'jfif',
  'png',
  'webp',
  'avif',
  'gif',
  'svg',
  'bmp',
  'ico',
  'tif',
  'tiff',
]);

const VIDEO_EXTENSIONS = new Set([
  'mp4',
  'm4v',
  'webm',
  'mov',
  'ogv',
  'ogg',
  'mkv',
  'avi',
]);

interface GitHubContentEntry {
  name: string;
  path: string;
  type: 'file' | 'dir' | string;
  size: number;
  sha: string;
  download_url: string | null;
}

interface DetectedRepo {
  owner: string;
  repo: string;
}

/**
 * Dynamically detects the hosting GitHub owner and repository from
 * window.location when served from *.github.io (no hardcoded names).
 */
export function detectGitHubRepoFromLocation(
  loc: Location = window.location,
): DetectedRepo | null {
  const host = loc.hostname.toLowerCase();
  if (!host.endsWith('.github.io')) return null;

  const owner = host.slice(0, -'.github.io'.length);
  if (!owner) return null;

  const firstSegment = loc.pathname.split('/').filter(Boolean)[0];
  // User/org root site (https://<owner>.github.io/) vs project site (https://<owner>.github.io/<repo>/)
  const repo = firstSegment || `${owner}.github.io`;
  return { owner, repo };
}

async function fetchFolderRecursive(
  owner: string,
  repo: string,
  apiPath: string,
  signal: AbortSignal,
  results: ImageItem[],
): Promise<void> {
  const url = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${apiPath
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

  const res = await fetch(url, {
    headers: { Accept: 'application/vnd.github+json' },
    signal,
  });
  if (!res.ok) {
    throw new Error(`GitHub API returned HTTP ${res.status} for ${apiPath}`);
  }

  const entries = (await res.json()) as GitHubContentEntry[];
  if (!Array.isArray(entries)) return;

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;

    if (entry.type === 'dir') {
      await fetchFolderRecursive(owner, repo, entry.path, signal, results);
      continue;
    }

    if (entry.type !== 'file' || !entry.download_url) continue;

    const dotIdx = entry.name.lastIndexOf('.');
    const ext = dotIdx > 0 ? entry.name.slice(dotIdx + 1).toLowerCase() : '';
    const isVideo = VIDEO_EXTENSIONS.has(ext);
    if (!IMAGE_EXTENSIONS.has(ext) && !isVideo) continue;

    const relativePath = entry.path.replace(/^images\/?/i, '');
    const slashIdx = relativePath.lastIndexOf('/');
    const folder = slashIdx >= 0 ? relativePath.slice(0, slashIdx) : '';

    results.push({
      id: relativePath,
      name: entry.name,
      relativePath,
      folder,
      format: ext.toUpperCase(),
      mediaType: isVideo ? 'video' : 'image',
      size: entry.size,
      width: null,
      height: null,
      modifiedAt: '',
      srcUrl: entry.download_url,
    });
  }
}

/**
 * Fallback loader used ONLY if ./images-manifest.json is unavailable on a
 * *.github.io host. Reads the images/ folder directly from whichever GitHub
 * repository is serving the page.
 */
export async function loadImagesFromCurrentGitHubRepo(
  signal: AbortSignal,
): Promise<ImageItem[] | null> {
  const detected = detectGitHubRepoFromLocation();
  if (!detected) return null;

  const results: ImageItem[] = [];
  await fetchFolderRecursive(
    detected.owner,
    detected.repo,
    'images',
    signal,
    results,
  );
  return results;
}
