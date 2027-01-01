import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Folder, Maximize2, Play, Star } from 'lucide-react';
import type { ImageItem, ViewMode } from '../types';
import {
  buildImageUrl,
  formatBytes,
  formatDate,
  formatDuration,
  formatResolution,
  isVideoItem,
  stripExtension,
} from '../utils/format';

interface ImageGridProps {
  images: ImageItem[];
  viewMode: ViewMode;
  favorites: Set<string>;
  showFolderBadge?: boolean;
  paused?: boolean;
  onOpenImage: (image: ImageItem) => void;
  onToggleFavorite: (id: string) => void;
  onImageLoadedDimensions?: (
    id: string,
    width: number,
    height: number,
    duration?: number | null,
  ) => void;
}

interface ImageCardProps {
  image: ImageItem;
  priority: boolean;
  viewMode: ViewMode;
  isFavorite: boolean;
  showFolderBadge: boolean;
  isFocusedVideo: boolean;
  onRegisterVideo: (id: string, el: HTMLElement | null) => void;
  onHoverChange: (id: string, hovering: boolean) => void;
  onFocusChange: (id: string, focused: boolean) => void;
  onOpen: (image: ImageItem) => void;
  onToggleFavorite: (id: string) => void;
  onDimensions?: (
    id: string,
    width: number,
    height: number,
    duration?: number | null,
  ) => void;
}

interface VisibleMetrics {
  ratio: number;
  visibleHeight: number;
  centerDistance: number;
}

const INTERSECTION_THRESHOLDS = [0, 0.25, 0.5, 0.75, 1];
const MIN_FOCUS_VISIBLE_RATIO = 0.45;
const MIN_VIEWPORT_COVERAGE_RATIO = 0.6;

function getReducedMotionPreference(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getVisibleMetrics(el: HTMLElement): VisibleMetrics | null {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;

  const vh = window.innerHeight || document.documentElement.clientHeight;
  const vw = window.innerWidth || document.documentElement.clientWidth;
  if (vh <= 0 || vw <= 0) return null;

  const visTop = Math.max(rect.top, 0);
  const visBottom = Math.min(rect.bottom, vh);
  const visLeft = Math.max(rect.left, 0);
  const visRight = Math.min(rect.right, vw);
  const visibleHeight = Math.max(0, visBottom - visTop);
  const visibleWidth = Math.max(0, visRight - visLeft);

  if (visibleHeight <= 0 || visibleWidth <= 0) return null;

  const ratio = (visibleWidth * visibleHeight) / (rect.width * rect.height);
  const cardCenterX = rect.left + rect.width / 2;
  const cardCenterY = rect.top + rect.height / 2;
  const centerDistance = Math.hypot(
    cardCenterX - vw / 2,
    (cardCenterY - vh / 2) * 1.15,
  );

  return { ratio, visibleHeight, centerDistance };
}

function ImageCard({
  image,
  priority,
  viewMode,
  isFavorite,
  showFolderBadge,
  isFocusedVideo,
  onRegisterVideo,
  onHoverChange,
  onFocusChange,
  onOpen,
  onToggleFavorite,
  onDimensions,
}: ImageCardProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const url =
    image.srcUrl ??
    buildImageUrl(image.relativePath, `${image.size}-${image.modifiedAt}`);
  const isVideo = isVideoItem(image);
  const isGif = !isVideo && image.format.toUpperCase() === 'GIF';
  const videoPreviewUrl = url.includes('#') ? url : `${url}#t=0.001`;
  const resolution = formatResolution(image.width, image.height);
  const durationLabel = isVideo ? formatDuration(image.duration) : null;

  const articleRefCallback = useCallback(
    (el: HTMLElement | null) => {
      if (isVideo) {
        onRegisterVideo(image.id, el);
      }
    },
    [isVideo, image.id, onRegisterVideo],
  );

  useEffect(() => {
    if (!isVideo) return;
    const video = videoRef.current;
    if (!video) return;

    if (!isFocusedVideo || failed) {
      video.pause();
      setIsPreviewing(false);
      return;
    }

    let cancelled = false;
    const playPromise = video.play();
    if (playPromise) {
      playPromise
        .then(() => {
          if (cancelled) {
            video.pause();
          } else {
            setIsPreviewing(true);
          }
        })
        .catch(() => {
          if (!cancelled) setIsPreviewing(false);
        });
    } else {
      setIsPreviewing(true);
    }

    return () => {
      cancelled = true;
    };
  }, [isVideo, isFocusedVideo, failed]);

  const handleMouseEnter = isVideo ? () => onHoverChange(image.id, true) : undefined;
  const handleMouseLeave = isVideo ? () => onHoverChange(image.id, false) : undefined;
  const handleFocus = isVideo ? () => onFocusChange(image.id, true) : undefined;
  const handleBlur = isVideo
    ? (e: React.FocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          onFocusChange(image.id, false);
        }
      }
    : undefined;

  const ariaExtra = isVideo
    ? `, video${durationLabel ? ` ${durationLabel}` : ''}`
    : isGif && image.animated
      ? ', animated GIF'
      : '';

  const mediaEl = failed ? (
    <div
      className="image-error"
      role="img"
      aria-label={`Failed to load ${image.name}`}
    >
      <span>{isVideo ? 'Unable to preview' : 'Unable to load'}</span>
    </div>
  ) : isVideo ? (
    <video
      ref={videoRef}
      src={videoPreviewUrl}
      muted
      loop
      playsInline
      preload="metadata"
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      aria-label={stripExtension(image.name)}
      className={`image-thumb${loaded ? ' is-loaded' : ''}`}
      onLoadedMetadata={(e) => {
        setLoaded(true);
        const el = e.currentTarget;
        const w = el.videoWidth;
        const h = el.videoHeight;
        const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
        if (
          onDimensions &&
          ((w > 0 && h > 0 && (image.width !== w || image.height !== h)) ||
            (dur !== null && image.duration !== dur))
        ) {
          onDimensions(image.id, w || image.width || 0, h || image.height || 0, dur);
        }
      }}
      onLoadedData={() => setLoaded(true)}
      onPlay={() => setIsPreviewing(true)}
      onPause={() => setIsPreviewing(false)}
      onError={() => {
        setIsPreviewing(false);
        setFailed(true);
      }}
    />
  ) : (
    <img
      src={url}
      alt={stripExtension(image.name)}
      width={image.width ?? undefined}
      height={image.height ?? undefined}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      className={`image-thumb${loaded ? ' is-loaded' : ''}`}
      onLoad={(e) => {
        setLoaded(true);
        const el = e.currentTarget;
        if (
          onDimensions &&
          el.naturalWidth > 0 &&
          el.naturalHeight > 0 &&
          (image.width !== el.naturalWidth || image.height !== el.naturalHeight)
        ) {
          onDimensions(image.id, el.naturalWidth, el.naturalHeight);
        }
      }}
      onError={() => setFailed(true)}
    />
  );

  if (viewMode === 'list') {
    return (
      <article
        ref={isVideo ? articleRefCallback : undefined}
        className={`list-row${isVideo ? ' is-video' : ''}${isPreviewing ? ' is-previewing' : ''}${isFavorite ? ' is-favorite' : ''}`}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        onFocus={handleFocus}
        onBlur={handleBlur}
      >
        <button
          type="button"
          className="list-row-trigger"
          onClick={() => onOpen(image)}
          aria-label={`Open ${image.name} (${resolution}, ${formatBytes(image.size)}${ariaExtra})`}
        >
          <div className="list-thumb-frame">
            {!loaded && !failed && <div className="image-skeleton" aria-hidden="true" />}
            {mediaEl}
            {isVideo && !failed && !isPreviewing && (
              <span className="list-play-dot" aria-hidden="true">
                <Play size={11} fill="currentColor" strokeWidth={0} />
              </span>
            )}
          </div>

          <div className="list-row-main">
            <span className="list-row-name" title={image.relativePath}>
              {image.name}
            </span>
            <div className="list-row-sub">
              {image.folder && (
                <span className="list-folder-chip">
                  <Folder size={11} aria-hidden="true" />
                  <span>{image.folder}</span>
                </span>
              )}
              {isGif && image.animated && <span className="list-meta-tag">Animated</span>}
            </div>
          </div>

          <span
            className={`format-badge list-col-format${isGif ? ' format-badge-gif' : ''}${isVideo ? ' format-badge-video' : ''}`}
          >
            {image.format}
          </span>
          <span className="list-col list-col-res tabular hide-mobile">
            {resolution}
            {durationLabel ? ` · ${durationLabel}` : ''}
          </span>
          <span className="list-col list-col-size tabular">{formatBytes(image.size)}</span>
          <span className="list-col list-col-date hide-mobile">
            {image.modifiedAt ? formatDate(image.modifiedAt) : '—'}
          </span>
        </button>

        <div className="list-row-actions">
          <button
            type="button"
            className={`card-action-btn${isFavorite ? ' is-fav' : ''}`}
            onClick={() => onToggleFavorite(image.id)}
            aria-label={
              isFavorite ? `Remove ${image.name} from favorites` : `Add ${image.name} to favorites`
            }
            aria-pressed={isFavorite}
            title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
          >
            <Star size={14} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>
          <a
            href={url}
            download={image.name}
            className="card-action-btn"
            aria-label={`Download ${image.name}`}
            title="Download original"
          >
            <Download size={14} />
          </a>
        </div>
      </article>
    );
  }

  return (
    <article
      ref={isVideo ? articleRefCallback : undefined}
      className={`image-card${isVideo ? ' is-video' : ''}${isPreviewing ? ' is-previewing' : ''}${isFavorite ? ' is-favorite' : ''}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onFocus={handleFocus}
      onBlur={handleBlur}
    >
      <div className="card-quick-actions">
        <button
          type="button"
          className={`card-action-btn${isFavorite ? ' is-fav' : ''}`}
          onClick={() => onToggleFavorite(image.id)}
          aria-label={
            isFavorite ? `Remove ${image.name} from favorites` : `Add ${image.name} to favorites`
          }
          aria-pressed={isFavorite}
          title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
        >
          <Star size={14} fill={isFavorite ? 'currentColor' : 'none'} />
        </button>
        <a
          href={url}
          download={image.name}
          className="card-action-btn card-action-download"
          aria-label={`Download ${image.name}`}
          title="Download original"
        >
          <Download size={14} />
        </a>
      </div>

      <button
        type="button"
        className="image-card-trigger"
        onClick={() => onOpen(image)}
        aria-label={`Maximize ${image.name} (${resolution}, ${formatBytes(image.size)}${ariaExtra})`}
      >
        <div className="image-frame">
          {!loaded && !failed && (
            <div className="image-skeleton" aria-hidden="true" />
          )}

          {mediaEl}

          {isGif && (
            <span
              className="gif-corner-badge"
              aria-hidden="true"
              title={image.animated ? 'Animated GIF' : 'GIF image'}
            >
              {image.animated ? 'GIF · ANIM' : 'GIF'}
            </span>
          )}

          {isVideo && (
            <>
              <span
                className="video-corner-badge"
                aria-hidden="true"
                title="Video file"
              >
                <Play size={10} fill="currentColor" strokeWidth={0} />
                <span>{durationLabel ?? 'VIDEO'}</span>
              </span>

              {!failed && !isPreviewing && (
                <span className="video-play-indicator" aria-hidden="true">
                  <Play size={22} fill="currentColor" strokeWidth={0} />
                </span>
              )}
            </>
          )}

          <div className="image-hover-overlay" aria-hidden="true">
            <span className="expand-pill">
              <Maximize2 size={14} />
              <span>{isVideo ? 'Play & zoom' : 'View original'}</span>
            </span>
          </div>
        </div>

        <div className="image-card-meta">
          <div className="image-card-title-row">
            <span className="image-name" title={image.relativePath}>
              {image.name}
            </span>
            <span
              className={`format-badge${isGif ? ' format-badge-gif' : ''}${isVideo ? ' format-badge-video' : ''}`}
            >
              {image.format}
            </span>
          </div>
          <div className="image-card-sub">
            <span className="tabular">{resolution}</span>
            {durationLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular">{durationLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="tabular">{formatBytes(image.size)}</span>
            {isGif && image.animated && (
              <>
                <span aria-hidden="true">·</span>
                <span>Animated</span>
              </>
            )}
            {showFolderBadge && image.folder && (
              <span className="folder-inline-tag" title={`Folder: ${image.folder}`}>
                <Folder size={10} aria-hidden="true" />
                <span>{image.folder}</span>
              </span>
            )}
          </div>
        </div>
      </button>
    </article>
  );
}

export function ImageGrid({
  images,
  viewMode,
  favorites,
  showFolderBadge = false,
  paused = false,
  onOpenImage,
  onToggleFavorite,
  onImageLoadedDimensions,
}: ImageGridProps) {
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [pageHidden, setPageHidden] = useState(
    () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
  );
  const [reducedMotion, setReducedMotion] = useState(getReducedMotionPreference);

  const videoElementsRef = useRef<Map<string, HTMLElement>>(new Map());
  const elementToIdRef = useRef<WeakMap<Element, string>>(new WeakMap());
  const visibleVideoIdsRef = useRef<Set<string>>(new Set());
  const observerRef = useRef<IntersectionObserver | null>(null);
  const hoveredIdRef = useRef<string | null>(null);
  const focusedIdRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  const pageHiddenRef = useRef(pageHidden);
  pageHiddenRef.current = pageHidden;
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;

  const evaluateActiveVideo = useCallback(() => {
    if (pausedRef.current || pageHiddenRef.current || reducedMotionRef.current) {
      setActiveVideoId(null);
      return;
    }

    const elements = videoElementsRef.current;
    if (elements.size === 0) {
      setActiveVideoId(null);
      return;
    }

    const hoveredId = hoveredIdRef.current;
    if (hoveredId) {
      const hoveredEl = elements.get(hoveredId);
      if (hoveredEl && getVisibleMetrics(hoveredEl)) {
        setActiveVideoId(hoveredId);
        return;
      }
    }

    const focusedId = focusedIdRef.current;
    if (focusedId) {
      const focusedEl = elements.get(focusedId);
      if (focusedEl && getVisibleMetrics(focusedEl)) {
        setActiveVideoId(focusedId);
        return;
      }
    }

    const vh = window.innerHeight || document.documentElement.clientHeight;
    const candidates = observerRef.current
      ? visibleVideoIdsRef.current
      : new Set(elements.keys());

    let bestId: string | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    let bestRatio = -1;

    for (const id of candidates) {
      const el = elements.get(id);
      if (!el) continue;
      const metrics = getVisibleMetrics(el);
      if (!metrics) continue;

      const coversViewport = metrics.visibleHeight >= vh * MIN_VIEWPORT_COVERAGE_RATIO;
      if (metrics.ratio < MIN_FOCUS_VISIBLE_RATIO && !coversViewport) continue;

      if (
        metrics.centerDistance < bestDistance - 1 ||
        (Math.abs(metrics.centerDistance - bestDistance) <= 1 && metrics.ratio > bestRatio)
      ) {
        bestId = id;
        bestDistance = metrics.centerDistance;
        bestRatio = metrics.ratio;
      }
    }

    setActiveVideoId(bestId);
  }, []);

  const scheduleEvaluate = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      evaluateActiveVideo();
    });
  }, [evaluateActiveVideo]);

  useEffect(() => {
    const onVisibilityChange = () => {
      setPageHidden(document.visibilityState === 'hidden');
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    setReducedMotion(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver !== 'undefined') {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const id = elementToIdRef.current.get(entry.target);
            if (!id) continue;
            if (entry.isIntersecting) {
              visibleVideoIdsRef.current.add(id);
            } else {
              visibleVideoIdsRef.current.delete(id);
            }
          }
          scheduleEvaluate();
        },
        { threshold: INTERSECTION_THRESHOLDS },
      );
      observerRef.current = observer;

      for (const el of videoElementsRef.current.values()) {
        observer.observe(el);
      }
    }

    window.addEventListener('scroll', scheduleEvaluate, { passive: true });
    window.addEventListener('resize', scheduleEvaluate, { passive: true });
    scheduleEvaluate();

    return () => {
      if (observerRef.current) {
        observerRef.current.disconnect();
        observerRef.current = null;
      }
      visibleVideoIdsRef.current.clear();
      window.removeEventListener('scroll', scheduleEvaluate);
      window.removeEventListener('resize', scheduleEvaluate);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [scheduleEvaluate]);

  useEffect(() => {
    evaluateActiveVideo();
  }, [paused, pageHidden, reducedMotion, images, viewMode, evaluateActiveVideo]);

  const handleRegisterVideo = useCallback(
    (id: string, el: HTMLElement | null) => {
      const prev = videoElementsRef.current.get(id);
      if (prev === el) return;

      if (prev) {
        observerRef.current?.unobserve(prev);
        visibleVideoIdsRef.current.delete(id);
        videoElementsRef.current.delete(id);
      }

      if (el) {
        videoElementsRef.current.set(id, el);
        elementToIdRef.current.set(el, id);
        observerRef.current?.observe(el);
      } else {
        if (hoveredIdRef.current === id) hoveredIdRef.current = null;
        if (focusedIdRef.current === id) focusedIdRef.current = null;
      }

      scheduleEvaluate();
    },
    [scheduleEvaluate],
  );

  const handleHoverChange = useCallback(
    (id: string, hovering: boolean) => {
      if (hovering) {
        hoveredIdRef.current = id;
      } else if (hoveredIdRef.current === id) {
        hoveredIdRef.current = null;
      }
      evaluateActiveVideo();
    },
    [evaluateActiveVideo],
  );

  const handleFocusChange = useCallback(
    (id: string, focused: boolean) => {
      if (focused) {
        focusedIdRef.current = id;
      } else if (focusedIdRef.current === id) {
        focusedIdRef.current = null;
      }
      evaluateActiveVideo();
    },
    [evaluateActiveVideo],
  );

  return (
    <section
      className={viewMode === 'list' ? 'media-list' : `image-grid view-${viewMode}`}
      aria-label="Media listing"
    >
      {images.map((image, index) => (
        <ImageCard
          key={image.id}
          image={image}
          priority={index < 4}
          viewMode={viewMode}
          isFavorite={favorites.has(image.id)}
          showFolderBadge={showFolderBadge}
          isFocusedVideo={!paused && !pageHidden && !reducedMotion && activeVideoId === image.id}
          onRegisterVideo={handleRegisterVideo}
          onHoverChange={handleHoverChange}
          onFocusChange={handleFocusChange}
          onOpen={onOpenImage}
          onToggleFavorite={onToggleFavorite}
          onDimensions={onImageLoadedDimensions}
        />
      ))}
    </section>
  );
}
