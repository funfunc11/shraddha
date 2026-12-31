import { useRef, useState } from 'react';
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
  onOpen: (image: ImageItem) => void;
  onToggleFavorite: (id: string) => void;
  onDimensions?: (
    id: string,
    width: number,
    height: number,
    duration?: number | null,
  ) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function ImageCard({
  image,
  priority,
  viewMode,
  isFavorite,
  showFolderBadge,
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

  const startPreview = () => {
    if (!isVideo || failed || prefersReducedMotion()) return;
    const video = videoRef.current;
    if (!video) return;
    const playPromise = video.play();
    if (playPromise) {
      playPromise
        .then(() => setIsPreviewing(true))
        .catch(() => setIsPreviewing(false));
    } else {
      setIsPreviewing(true);
    }
  };

  const stopPreview = () => {
    if (!isVideo) return;
    const video = videoRef.current;
    setIsPreviewing(false);
    if (!video) return;
    video.pause();
  };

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
      onError={() => setFailed(true)}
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
        className={`list-row${isVideo ? ' is-video' : ''}${isFavorite ? ' is-favorite' : ''}`}
        onMouseEnter={startPreview}
        onMouseLeave={stopPreview}
      >
        <button
          type="button"
          className="list-row-trigger"
          onClick={() => onOpen(image)}
          onFocus={startPreview}
          onBlur={stopPreview}
          aria-label={`Open ${image.name} (${resolution}, ${formatBytes(image.size)}${ariaExtra})`}
        >
          <div className="list-thumb-frame">
            {!loaded && !failed && <div className="image-skeleton" aria-hidden="true" />}
            {mediaEl}
            {isVideo && !failed && (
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
      className={`image-card${isVideo ? ' is-video' : ''}${isFavorite ? ' is-favorite' : ''}`}
      onMouseEnter={startPreview}
      onMouseLeave={stopPreview}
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
        onFocus={startPreview}
        onBlur={stopPreview}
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
  onOpenImage,
  onToggleFavorite,
  onImageLoadedDimensions,
}: ImageGridProps) {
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
          onOpen={onOpenImage}
          onToggleFavorite={onToggleFavorite}
          onDimensions={onImageLoadedDimensions}
        />
      ))}
    </section>
  );
}
