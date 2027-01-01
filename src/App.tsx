import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EmptyState } from './components/EmptyState';
import { Header } from './components/Header';
import { ImageGrid } from './components/ImageGrid';
import { Lightbox } from './components/Lightbox';
import { Pagination } from './components/Pagination';
import { ShortcutsModal } from './components/ShortcutsModal';
import { Toast } from './components/Toast';
import { Toolbar } from './components/Toolbar';
import type {
  ImageItem,
  ImageManifest,
  MediaTypeFilter,
  SortOption,
  ThemeMode,
  ViewMode,
} from './types';
import { isVideoItem } from './utils/format';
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

const FAVORITES_KEY = 'gallery-favorites';
const VIEW_MODE_KEY = 'gallery-view-mode';
const VALID_VIEW_MODES = new Set<ViewMode>(['compact', 'comfortable', 'large', 'list']);

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.dataset.theme;
    if (attr === 'light' || attr === 'dark') return attr;
  }
  return 'dark';
}

function getInitialViewMode(): ViewMode {
  try {
    const stored = localStorage.getItem(VIEW_MODE_KEY) as ViewMode | null;
    if (stored && VALID_VIEW_MODES.has(stored)) return stored;
  } catch {
    // Ignore storage access errors
  }
  return 'comfortable';
}

function getInitialFavorites(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((item): item is string => typeof item === 'string'));
    }
  } catch {
    // Ignore parse/storage errors
  }
  return new Set();
}

export default function App() {
  const initialUrl = useMemo(() => readUrlState(), []);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [images, setImages] = useState<ImageItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [page, setPage] = useState(initialUrl.page);
  const [pageSize, setPageSize] = useState(initialUrl.pageSize);
  const [query, setQuery] = useState(initialUrl.query);
  const [sort, setSort] = useState<SortOption>(initialUrl.sort);
  const [folder, setFolder] = useState(initialUrl.folder);
  const [format, setFormat] = useState(initialUrl.format);
  const [mediaType, setMediaType] = useState<MediaTypeFilter>(initialUrl.mediaType);
  const [favoritesOnly, setFavoritesOnly] = useState(initialUrl.favoritesOnly);

  const [activeImageId, setActiveImageId] = useState<string | null>(
    initialUrl.item || null,
  );
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
  const [favorites, setFavorites] = useState<Set<string>>(getInitialFavorites);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2100);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // Sync theme attribute & localStorage
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('gallery-theme', theme);
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }, [theme]);

  // Persist view mode
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_MODE_KEY, viewMode);
    } catch {
      // Ignore storage errors
    }
  }, [viewMode]);

  // Persist favorites
  useEffect(() => {
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(Array.from(favorites)));
    } catch {
      // Ignore storage errors
    }
  }, [favorites]);

  // Global keyboard shortcuts: / or Ctrl/Cmd+K for search, ? for shortcuts modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target;
      const isTyping =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!activeImageId && !showShortcuts) {
          e.preventDefault();
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }
        return;
      }

      if (isTyping) return;

      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        setShowShortcuts((v) => !v);
        return;
      }

      if (e.key === '/' && !activeImageId && !showShortcuts) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeImageId, showShortcuts]);

  // Load media manifest generated from the images/ folder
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
          throw new Error(`Failed to load media manifest (HTTP ${res.status})`);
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
        setError(err instanceof Error ? err.message : 'Failed to load media.');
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
      setMediaType(next.mediaType);
      setFavoritesOnly(next.favoritesOnly);
      setActiveImageId(next.item || null);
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

  const { imageCount, videoCount, totalBytes, activeFavoriteCount } = useMemo(() => {
    let imgs = 0;
    let vids = 0;
    let bytes = 0;
    let favs = 0;
    for (const item of images) {
      if (isVideoItem(item)) vids += 1;
      else imgs += 1;
      bytes += item.size;
      if (favorites.has(item.id)) favs += 1;
    }
    return {
      imageCount: imgs,
      videoCount: vids,
      totalBytes: bytes,
      activeFavoriteCount: favs,
    };
  }, [images, favorites]);

  const filteredImages = useMemo(() => {
    const needle = query.trim().toLowerCase();

    const filtered = images.filter((img) => {
      if (favoritesOnly && !favorites.has(img.id)) return false;
      if (mediaType === 'video' && !isVideoItem(img)) return false;
      if (mediaType === 'image' && isVideoItem(img)) return false;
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
        case 'resolution-desc': {
          const areaA = (a.width ?? 0) * (a.height ?? 0);
          const areaB = (b.width ?? 0) * (b.height ?? 0);
          if (areaB !== areaA) return areaB - areaA;
          return naturalCollator.compare(a.relativePath, b.relativePath);
        }
        case 'date-desc':
          return b.modifiedAt.localeCompare(a.modifiedAt);
        case 'date-asc':
          return a.modifiedAt.localeCompare(b.modifiedAt);
        default:
          return 0;
      }
    });

    return sorted;
  }, [images, query, sort, folder, format, mediaType, favoritesOnly, favorites]);

  const totalPages = Math.max(1, Math.ceil(filteredImages.length / pageSize));
  const safePage = Math.min(page, totalPages);

  useEffect(() => {
    if (!loading && page !== safePage) {
      setPage(safePage);
    }
  }, [loading, page, safePage]);

  // Keep active deep link valid once manifest loads
  const activeIndex = useMemo(() => {
    if (!activeImageId) return -1;
    return filteredImages.findIndex((img) => img.id === activeImageId);
  }, [filteredImages, activeImageId]);

  useEffect(() => {
    if (loading || !activeImageId) return;
    const existsInAll = images.some((img) => img.id === activeImageId);
    if (!existsInAll) {
      setActiveImageId(null);
    }
  }, [loading, activeImageId, images]);

  // Keep URL query parameters in sync
  useEffect(() => {
    if (loading) return;
    writeUrlState(
      {
        page: safePage,
        pageSize,
        query,
        sort,
        folder,
        format,
        mediaType,
        favoritesOnly,
        item: activeIndex >= 0 ? filteredImages[activeIndex].id : '',
      },
      true,
    );
  }, [
    loading,
    safePage,
    pageSize,
    query,
    sort,
    folder,
    format,
    mediaType,
    favoritesOnly,
    activeIndex,
    filteredImages,
  ]);

  const paginatedImages = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredImages.slice(start, start + pageSize);
  }, [filteredImages, safePage, pageSize]);

  const handlePageChange = useCallback(
    (nextPage: number) => {
      const clamped = Math.max(1, Math.min(totalPages, nextPage));
      setPage(clamped);
      writeUrlState(
        {
          page: clamped,
          pageSize,
          query,
          sort,
          folder,
          format,
          mediaType,
          favoritesOnly,
          item: '',
        },
        false,
      );
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [totalPages, pageSize, query, sort, folder, format, mediaType, favoritesOnly],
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

  const handleMediaTypeChange = useCallback((value: MediaTypeFilter) => {
    setMediaType(value);
    setFormat('');
    setPage(1);
  }, []);

  const handleToggleFavoritesOnly = useCallback(() => {
    setFavoritesOnly((v) => !v);
    setPage(1);
  }, []);

  const handleToggleFavorite = useCallback(
    (id: string) => {
      setFavorites((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
          if (!activeImageId) showToast('Removed from favorites');
        } else {
          next.add(id);
          if (!activeImageId) showToast('Added to favorites');
        }
        return next;
      });
    },
    [activeImageId, showToast],
  );

  const handleResetFilters = useCallback(() => {
    setQuery('');
    setFolder('');
    setFormat('');
    setMediaType('all');
    setFavoritesOnly(false);
    setSort(DEFAULT_SORT);
    setPageSize(DEFAULT_PAGE_SIZE);
    setPage(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const handleClearFilters = useCallback(() => {
    setQuery('');
    setFolder('');
    setFormat('');
    setMediaType('all');
    setFavoritesOnly(false);
    setPage(1);
    showToast('Filters cleared');
  }, [showToast]);

  const handleDimensionsDetected = useCallback(
    (id: string, width: number, height: number, duration?: number | null) => {
      setImages((prev) =>
        prev.map((img) => {
          if (img.id !== id) return img;
          const nextW = width > 0 ? width : img.width;
          const nextH = height > 0 ? height : img.height;
          const nextDuration =
            duration !== undefined ? duration : img.duration;
          if (
            nextW === img.width &&
            nextH === img.height &&
            nextDuration === img.duration
          ) {
            return img;
          }
          return {
            ...img,
            width: nextW,
            height: nextH,
            ...(nextDuration !== undefined ? { duration: nextDuration } : {}),
          };
        }),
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
        imageCount={imageCount}
        videoCount={videoCount}
        totalBytes={totalBytes}
        favoriteCount={activeFavoriteCount}
        favoritesOnly={favoritesOnly}
        onToggleFavorites={handleToggleFavoritesOnly}
        onOpenShortcuts={() => setShowShortcuts(true)}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        onResetFilters={handleResetFilters}
      />

      <main className="container main-content">
        {loading ? (
          <div className="loading-grid" aria-busy="true" aria-label="Loading media">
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
              searchInputRef={searchInputRef}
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
              mediaType={mediaType}
              onMediaTypeChange={handleMediaTypeChange}
              imageCount={imageCount}
              videoCount={videoCount}
              favoritesOnly={favoritesOnly}
              favoriteCount={activeFavoriteCount}
              onToggleFavoritesOnly={handleToggleFavoritesOnly}
              viewMode={viewMode}
              onViewModeChange={setViewMode}
              onClearFilters={handleClearFilters}
              filteredCount={filteredImages.length}
              totalCount={images.length}
            />

            {filteredImages.length === 0 ? (
              <EmptyState mode="no-matches" onClearFilters={handleClearFilters} />
            ) : (
              <>
                <ImageGrid
                  images={paginatedImages}
                  viewMode={viewMode}
                  favorites={favorites}
                  showFolderBadge={folders.length > 0 && folder === ''}
                  paused={activeIndex >= 0}
                  onOpenImage={(img) => setActiveImageId(img.id)}
                  onToggleFavorite={handleToggleFavorite}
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
          <span>All images and videos are served untouched at original resolution and quality.</span>
          <span className="footer-sep" aria-hidden="true">·</span>
          <span>
            Press <kbd className="footer-kbd">?</kbd> for keyboard shortcuts
          </span>
        </div>
      </footer>

      {activeIndex >= 0 && (
        <Lightbox
          images={filteredImages}
          currentIndex={activeIndex}
          isFavorite={favorites.has(filteredImages[activeIndex].id)}
          favorites={favorites}
          onToggleFavorite={handleToggleFavorite}
          onClose={() => setActiveImageId(null)}
          onNavigate={handleLightboxNavigate}
          onOpenShortcuts={() => setShowShortcuts(true)}
          onMediaMetadata={handleDimensionsDetected}
        />
      )}

      <ShortcutsModal open={showShortcuts} onClose={() => setShowShortcuts(false)} />
      {activeIndex < 0 && <Toast message={toastMsg} placement="page" />}
    </div>
  );
}
