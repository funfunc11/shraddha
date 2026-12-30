import { useCallback, useEffect, useMemo, useState } from 'react';
import { EmptyState } from './components/EmptyState';
import { Header } from './components/Header';
import { ImageGrid } from './components/ImageGrid';
import { Lightbox } from './components/Lightbox';
import { Pagination } from './components/Pagination';
import { Toolbar } from './components/Toolbar';
import type { ImageItem, ImageManifest, SortOption, ThemeMode } from './types';
import { loadImagesFromCurrentGitHubRepo } from './utils/githubFallback';
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_SORT,
  readUrlState,
  writeUrlState,
} from './utils/urlState';

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
  }
  return 'dark';
}

export default function App() {
  const initialUrl = useMemo(() => readUrlState(), []);

  const [images, setImages] = useState<ImageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(initialUrl.page);
  const [pageSize, setPageSize] = useState(initialUrl.pageSize);
  const [query, setQuery] = useState(initialUrl.query);
  const [sort, setSort] = useState<SortOption>(initialUrl.sort);
  const [folder, setFolder] = useState(initialUrl.folder);
  const [format, setFormat] = useState(initialUrl.format);

  const [activeImageId, setActiveImageId] = useState<string | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  // Sync theme attribute & localStorage
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('gallery-theme', theme);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [theme]);

  // Load image manifest generated from the images/ folder
  useEffect(() => {
    const controller = new AbortController();

    async function loadManifest() {
      try {
        setLoading(true);
        setError(null);
        const res = await fetch('./images-manifest.json', {
          cache: 'no-cache',
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Failed to load image manifest (HTTP ${res.status})`);
        }
        const data = (await res.json()) as ImageManifest;
        setImages(Array.isArray(data.images) ? data.images : []);
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        try {
          const fallbackImages = await loadImagesFromCurrentGitHubRepo(
            controller.signal,
          );
          if (fallbackImages) {
            setImages(fallbackImages);
            setError(null);
            return;
          }
        } catch (fallbackErr) {
          if ((fallbackErr as Error).name === 'AbortError') return;
        }
        setError(err instanceof Error ? err.message : 'Failed to load images.');
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadManifest();
    return () => controller.abort();
  }, []);

  // Listen to browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      const next = readUrlState();
      setPage(next.page);
      setPageSize(next.pageSize);
      setQuery(next.query);
      setSort(next.sort);
      setFolder(next.folder);
      setFormat(next.format);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const folders = useMemo(() => {
    const unique = new Set<string>();
    for (const img of images) {
      if (img.folder) unique.add(img.folder);
    }
    return Array.from(unique).sort((a, b) => naturalCollator.compare(a, b));
  }, [images]);

  const { formats, formatCounts } = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const img of images) {
      if (!img.format) continue;
      const fmt = img.format.toUpperCase();
      counts[fmt] = (counts[fmt] ?? 0) + 1;
    }
    const list = Object.keys(counts).sort((a, b) => naturalCollator.compare(a, b));
    return { formats: list, formatCounts: counts };
  }, [images]);

  const totalBytes = useMemo(
    () => images.reduce((sum, img) => sum + img.size, 0),
    [images],
  );

  const filteredImages = useMemo(() => {
    const needle = query.trim().toLowerCase();

    const filtered = images.filter((img) => {
      if (folder === '__root__' && img.folder !== '') return false;
      if (folder && folder !== '__root__' && img.folder !== folder) return false;
      if (format && img.format.toUpperCase() !== format) return false;
      if (needle && !img.relativePath.toLowerCase().includes(needle)) return false;
      return true;
    });

    const sorted = [...filtered];
    sorted.sort((a, b) => {
      switch (sort) {
        case 'name-asc':
          return naturalCollator.compare(a.relativePath, b.relativePath);
        case 'name-desc':
          return naturalCollator.compare(b.relativePath, a.relativePath);
        case 'size-desc':
          return b.size - a.size;
        case 'size-asc':
          return a.size - b.size;
        case 'date-desc':
          return b.modifiedAt.localeCompare(a.modifiedAt);
        case 'date-asc':
          return a.modifiedAt.localeCompare(b.modifiedAt);
        default:
          return 0;
      }
    });

    return sorted;
  }, [images, query, sort, folder, format]);

  const totalPages = Math.max(1, Math.ceil(filteredImages.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (!loading && page !== safePage) {
      setPage(safePage);
    }
  }, [loading, page, safePage]);

  // Keep URL query parameters in sync (uses replace for search typing, push for page changes)
  useEffect(() => {
    if (loading) return;
    writeUrlState({ page: safePage, pageSize, query, sort, folder, format }, true);
  }, [loading, safePage, pageSize, query, sort, folder, format]);

  const paginatedImages = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredImages.slice(start, start + pageSize);
  }, [filteredImages, safePage, pageSize]);

  const activeIndex = useMemo(() => {
    if (!activeImageId) return -1;
    return filteredImages.findIndex((img) => img.id === activeImageId);
  }, [filteredImages, activeImageId]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      setPage(clamped);
      writeUrlState({ page: clamped, pageSize, query, sort, folder, format }, false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [totalPages, pageSize, query, sort, folder, format],
  );

  const handleQueryChange = useCallback((value: string) => {
    setQuery(value);
    setPage(1);
  }, []);

  const handleSortChange = useCallback((value: SortOption) => {
    setSort(value);
    setPage(1);
  }, []);

  const handlePageSizeChange = useCallback((value: number) => {
    setPageSize(value);
    setPage(1);
  }, []);

  const handleFolderChange = useCallback((value: string) => {
    setFolder(value);
    setPage(1);
  }, []);

  const handleFormatChange = useCallback((value: string) => {
    setFormat(value);
    setPage(1);
  }, []);

  const handleResetFilters = useCallback(() => {
    setQuery('');
    setFolder('');
    setFormat('');
    setSort(DEFAULT_SORT);
    setPageSize(DEFAULT_PAGE_SIZE);
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleClearFilters = useCallback(() => {
    setQuery('');
    setFolder('');
    setFormat('');
    setPage(1);
  }, []);

  const handleDimensionsDetected = useCallback(
    (id: string, width: number, height: number) => {
      setImages((prev) =>
        prev.map((img) =>
          img.id === id ? { ...img, width, height } : img,
        ),
      );
    },
    [],
  );

  const handleLightboxNavigate = useCallback(
    (nextIndex: number) => {
      const target = filteredImages[nextIndex];
      if (!target) return;
      setActiveImageId(target.id);
      const targetPage = Math.floor(nextIndex / pageSize) + 1;
      if (targetPage !== safePage) {
        setPage(targetPage);
      }
    },
    [filteredImages, pageSize, safePage],
  );

  return (
    <div className="app-shell">
      <Header
        totalCount={images.length}
        totalBytes={totalBytes}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onResetFilters={handleResetFilters}
      />

      <main className="container main-content">
        {loading ? (
          <div className="loading-grid" aria-busy="true" aria-label="Loading images">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="skeleton-card" />
            ))}
          </div>
        ) : error ? (
          <div className="empty-state" role="alert">
            <h2>Unable to load gallery</h2>
            <p>{error}</p>
          </div>
        ) : images.length === 0 ? (
          <EmptyState mode="empty-folder" />
        ) : (
          <>
            <Toolbar
              query={query}
              onQueryChange={handleQueryChange}
              sort={sort}
              onSortChange={handleSortChange}
              pageSize={pageSize}
              onPageSizeChange={handlePageSizeChange}
              folders={folders}
              folder={folder}
              onFolderChange={handleFolderChange}
              formats={formats}
              formatCounts={formatCounts}
              format={format}
              onFormatChange={handleFormatChange}
              filteredCount={filteredImages.length}
              totalCount={images.length}
            />

            {filteredImages.length === 0 ? (
              <EmptyState mode="no-matches" onClearFilters={handleClearFilters} />
            ) : (
              <>
                <ImageGrid
                  images={paginatedImages}
                  onOpenImage={(img) => setActiveImageId(img.id)}
                  onImageLoadedDimensions={handleDimensionsDetected}
                />

                <Pagination
                  currentPage={safePage}
                  totalPages={totalPages}
                  totalItems={filteredImages.length}
                  pageSize={pageSize}
                  onPageChange={handlePageChange}
                />
              </>
            )}
          </>
        )}
      </main>

      <footer className="site-footer">
        <div className="container footer-inner">
          <span>All images are served untouched at original resolution and quality.</span>
          <span className="footer-sep" aria-hidden="true">·</span>
          <span>Click any image to maximize &amp; zoom</span>
        </div>
      </footer>

      {activeIndex >= 0 && (
        <Lightbox
          images={filteredImages}
          currentIndex={activeIndex}
          onClose={() => setActiveImageId(null)}
          onNavigate={handleLightboxNavigate}
        />
      )}
    </div>
  );
}
