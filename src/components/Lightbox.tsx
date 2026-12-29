import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Grid,
  Maximize,
  Minimize,
  Scan,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ImageItem } from '../types';
import {
  buildImageUrl,
  formatBytes,
  formatDate,
  formatMegapixels,
  stripExtension,
} from '../utils/format';

interface LightboxProps {
  images: ImageItem[];
  currentIndex: number;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
}

interface ViewState {
  scale: number;
  panX: number;
  panY: number;
}

const ZOOM_STEP = 1.25;
const MIN_ABSOLUTE_SCALE = 0.05;
const MAX_SCALE_MULTIPLIER = 8;

export function Lightbox({
  images,
  currentIndex,
  onClose,
  onNavigate,
}: LightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [fitScale, setFitScale] = useState(1);
  const [view, setView] = useState<ViewState>({ scale: 1, panX: 0, panY: 0 });
  const [isLoaded, setIsLoaded] = useState(false);
  const [isError, setIsError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showChecker, setShowChecker] = useState(false);
  const [pixelated, setPixelated] = useState(false);

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    distance: number;
    scale: number;
    panX: number;
    panY: number;
    midX: number;
    midY: number;
  } | null>(null);
  const dragStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  const image = images[currentIndex];
  const url =
    image.srcUrl ??
    buildImageUrl(image.relativePath, `${image.size}-${image.modifiedAt}`);
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < images.length - 1;

  const computeFitScale = useCallback((w: number, h: number): number => {
    const stage = stageRef.current;
    if (!stage || w <= 0 || h <= 0) return 1;
    const rect = stage.getBoundingClientRect();
    const padX = 48;
    const padY = 48;
    const availW = Math.max(rect.width - padX, 64);
    const availH = Math.max(rect.height - padY, 64);
    // Cap initial fit at 100% for raster images so they aren't artificially upscaled.
    return Math.min(availW / w, availH / h, 1);
  }, []);

  const getScaleBounds = useCallback(
    (currentFit: number) => ({
      min: Math.min(currentFit * 0.5, MIN_ABSOLUTE_SCALE),
      max: Math.max(8, currentFit * MAX_SCALE_MULTIPLIER),
    }),
    [],
  );

  const clampScale = useCallback(
    (nextScale: number, currentFit = fitScale) => {
      const { min, max } = getScaleBounds(currentFit);
      return Math.min(max, Math.max(min, nextScale));
    },
    [fitScale, getScaleBounds],
  );

  // Open native modal dialog once mounted
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.body.style.overflow = prevOverflow;
      if (document.fullscreenElement === dialog) {
        document.exitFullscreen().catch(() => {});
      }
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  // Reset state whenever image changes
  useEffect(() => {
    setIsLoaded(false);
    setIsError(false);
    setPixelated(false);
    const initialW = image.width;
    const initialH = image.height;
    if (initialW && initialH) {
      const nextFit = computeFitScale(initialW, initialH);
      setNaturalSize({ w: initialW, h: initialH });
      setFitScale(nextFit);
      setView({ scale: nextFit, panX: 0, panY: 0 });
    } else {
      setNaturalSize(null);
      setFitScale(1);
      setView({ scale: 1, panX: 0, panY: 0 });
    }
  }, [image.id, image.width, image.height, computeFitScale]);

  // Track native Fullscreen API changes
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Recalculate fit scale when viewport resizes (preserving zoom if user zoomed in)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !naturalSize) return;

    const observer = new ResizeObserver(() => {
      const newFit = computeFitScale(naturalSize.w, naturalSize.h);
      setFitScale((prevFit) => {
        const wasAtFit = Math.abs(viewRef.current.scale - prevFit) < 0.005;
        if (wasAtFit) {
          setView({ scale: newFit, panX: 0, panY: 0 });
        }
        return newFit;
      });
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [naturalSize, computeFitScale]);

  const zoomAroundPoint = useCallback(
    (targetScale: number, clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      setView((prev) => {
        const nextScale = clampScale(targetScale);
        if (nextScale === prev.scale) return prev;
        const ratio = nextScale / prev.scale;
        const offsetX = clientX - centerX;
        const offsetY = clientY - centerY;
        const nextPanX = offsetX - (offsetX - prev.panX) * ratio;
        const nextPanY = offsetY - (offsetY - prev.panY) * ratio;

        if (nextScale <= fitScale + 0.001) {
          return { scale: nextScale, panX: 0, panY: 0 };
        }
        return { scale: nextScale, panX: nextPanX, panY: nextPanY };
      });
    },
    [clampScale, fitScale],
  );

  const zoomToCenter = useCallback(
    (targetScale: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      zoomAroundPoint(targetScale, rect.left + rect.width / 2, rect.top + rect.height / 2);
    },
    [zoomAroundPoint],
  );

  const resetToFit = useCallback(() => {
    setView({ scale: fitScale, panX: 0, panY: 0 });
  }, [fitScale]);

  const setActualSize = useCallback(() => {
    setView({ scale: 1, panX: 0, panY: 0 });
  }, []);

  const toggleDoubleClickZoom = useCallback(
    (clientX: number, clientY: number) => {
      const current = viewRef.current;
      const atFit = Math.abs(current.scale - fitScale) < 0.02;
      if (atFit) {
        // Jump to 100% native pixels (or 200% if image already fits at 100%)
        const target = fitScale < 0.9 ? 1 : 2;
        zoomAroundPoint(target, clientX, clientY);
      } else {
        resetToFit();
      }
    },
    [fitScale, zoomAroundPoint, resetToFit],
  );

  const toggleFullscreen = useCallback(async () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (dialog.requestFullscreen) {
        await dialog.requestFullscreen();
      }
    } catch {
      // Fullscreen may be blocked in embedded previews; ignore silently.
    }
  }, []);

  // Native non-passive wheel listener for smooth cursor-centered zoom
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Normalize trackpad pinch (ctrlKey + small deltaY) and mouse wheel ticks
      const delta = -e.deltaY;
      const factor = Math.exp(delta * (e.ctrlKey ? 0.01 : 0.0022));
      zoomAroundPoint(viewRef.current.scale * factor, e.clientX, e.clientY);
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [zoomAroundPoint]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      switch (e.key) {
        case 'ArrowLeft':
          if (hasPrev) {
            e.preventDefault();
            onNavigate(currentIndex - 1);
          }
          break;
        case 'ArrowRight':
          if (hasNext) {
            e.preventDefault();
            onNavigate(currentIndex + 1);
          }
          break;
        case '+':
        case '=':
          e.preventDefault();
          zoomToCenter(viewRef.current.scale * ZOOM_STEP);
          break;
        case '-':
        case '_':
          e.preventDefault();
          zoomToCenter(viewRef.current.scale / ZOOM_STEP);
          break;
        case '0':
          e.preventDefault();
          resetToFit();
          break;
        case '1':
          e.preventDefault();
          setActualSize();
          break;
        case 'f':
        case 'F':
          e.preventDefault();
          void toggleFullscreen();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentIndex,
    hasPrev,
    hasNext,
    onNavigate,
    zoomToCenter,
    resetToFit,
    setActualSize,
    toggleFullscreen,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only handle primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;

    stage.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      pinchRef.current = {
        distance: Math.max(dist, 1),
        scale: viewRef.current.scale,
        panX: viewRef.current.panX,
        panY: viewRef.current.panY,
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
      };
      dragStartRef.current = null;
      setIsDragging(true);
      return;
    }

    if (pointersRef.current.size === 1) {
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: viewRef.current.panX,
        panY: viewRef.current.panY,
      };
      if (viewRef.current.scale > fitScale + 0.005) {
        setIsDragging(true);
      }
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchRef.current && stageRef.current) {
      const [p1, p2] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;

      const pinch = pinchRef.current;
      const nextScale = clampScale(pinch.scale * (dist / pinch.distance));
      const rect = stageRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const ratio = nextScale / pinch.scale;
      const offsetX = pinch.midX - centerX;
      const offsetY = pinch.midY - centerY;
      const nextPanX = offsetX - (offsetX - pinch.panX) * ratio + (midX - pinch.midX);
      const nextPanY = offsetY - (offsetY - pinch.panY) * ratio + (midY - pinch.midY);

      setView({ scale: nextScale, panX: nextPanX, panY: nextPanY });
      return;
    }

    if (
      pointersRef.current.size === 1 &&
      dragStartRef.current &&
      viewRef.current.scale > fitScale + 0.005
    ) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      setView((prev) => ({
        ...prev,
        panX: dragStartRef.current!.panX + dx,
        panY: dragStartRef.current!.panY + dy,
      }));
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = dragStartRef.current;
    const moved = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 99;

    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
      setIsDragging(false);

      // Handle double-tap on touch devices
      if (e.pointerType === 'touch' && moved < 8) {
        const now = Date.now();
        const prev = lastTapRef.current;
        if (
          prev &&
          now - prev.time < 300 &&
          Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 32
        ) {
          toggleDoubleClickZoom(e.clientX, e.clientY);
          lastTapRef.current = null;
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        }
      } else if (
        e.pointerType === 'mouse' &&
        moved < 5 &&
        e.target === stageRef.current
      ) {
        // Clicking empty backdrop closes the lightbox
        onClose();
      }
    }
  };

  const zoomPercent = Math.round(view.scale * 100);
  const isAtFit = Math.abs(view.scale - fitScale) < 0.008;
  const isAtActual = Math.abs(view.scale - 1) < 0.008;
  const canPan = view.scale > fitScale + 0.005;
  const mpLabel = naturalSize
    ? formatMegapixels(naturalSize.w, naturalSize.h)
    : null;
  const supportsFullscreen =
    typeof document !== 'undefined' &&
    Boolean(document.documentElement.requestFullscreen);

  const renderedWidth = naturalSize ? naturalSize.w * view.scale : undefined;
  const renderedHeight = naturalSize ? naturalSize.h * view.scale : undefined;

  return (
    <dialog
      ref={dialogRef}
      className="lightbox"
      aria-label={`Image viewer: ${image.name}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      {/* Top Bar */}
      <div className="lightbox-topbar">
        <div className="lightbox-file-info">
          <span className="lightbox-title" title={image.relativePath}>
            {image.name}
          </span>
          <span className="lightbox-sub tabular">
            <span>
              {currentIndex + 1} / {images.length}
            </span>
            {naturalSize && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {naturalSize.w} × {naturalSize.h} px
                  {mpLabel ? ` (${mpLabel})` : ''}
                </span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatBytes(image.size)}</span>
            <span aria-hidden="true">·</span>
            <span>{image.format}</span>
            {image.modifiedAt && (
              <>
                <span className="hide-mobile" aria-hidden="true">
                  ·
                </span>
                <span className="hide-mobile">{formatDate(image.modifiedAt)}</span>
              </>
            )}
          </span>
        </div>

        <div className="lightbox-actions">
          <a
            href={url}
            download={image.name}
            className="lb-btn"
            title="Download original file (lossless)"
            aria-label="Download original file"
          >
            <Download size={17} />
          </a>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="lb-btn"
            title="Open original file in new tab"
            aria-label="Open original file in new tab"
          >
            <ExternalLink size={17} />
          </a>
          {supportsFullscreen && (
            <button
              type="button"
              className="lb-btn"
              onClick={() => void toggleFullscreen()}
              title={isFullscreen ? 'Exit fullscreen (F)' : 'Enter fullscreen (F)'}
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {isFullscreen ? <Minimize size={17} /> : <Maximize size={17} />}
            </button>
          )}
          <button
            type="button"
            className="lb-btn lb-btn-close"
            onClick={onClose}
            title="Close (Esc)"
            aria-label="Close image viewer"
          >
            <X size={19} />
          </button>
        </div>
      </div>

      {/* Main Pan/Zoom Stage */}
      <div
        ref={stageRef}
        className={`lightbox-stage${canPan ? ' can-pan' : ''}${isDragging ? ' is-dragging' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={(e) => {
          if (e.target === imageRef.current || e.target === stageRef.current) {
            toggleDoubleClickZoom(e.clientX, e.clientY);
          }
        }}
      >
        {!isLoaded && !isError && (
          <div className="lightbox-spinner" aria-label="Loading original image" />
        )}

        {isError ? (
          <div className="lightbox-error">
            <p>Could not load original image.</p>
            <a href={url} target="_blank" rel="noopener noreferrer" className="btn-secondary">
              Try opening directly
            </a>
          </div>
        ) : (
          <img
            key={image.id}
            ref={imageRef}
            src={url}
            alt={stripExtension(image.name)}
            draggable={false}
            decoding="sync"
            loading="eager"
            className={`lightbox-image${isLoaded ? ' is-loaded' : ''}${showChecker ? ' has-checker' : ''}${pixelated ? ' is-pixelated' : ''}`}
            style={{
              width: renderedWidth ? `${renderedWidth}px` : undefined,
              height: renderedHeight ? `${renderedHeight}px` : undefined,
              transform: `translate3d(${view.panX}px, ${view.panY}px, 0)`,
            }}
            onLoad={(e) => {
              const el = e.currentTarget;
              const w = el.naturalWidth || image.width || 1000;
              const h = el.naturalHeight || image.height || 1000;
              const nextFit = computeFitScale(w, h);
              setNaturalSize({ w, h });
              setFitScale(nextFit);
              setView({ scale: nextFit, panX: 0, panY: 0 });
              setIsLoaded(true);
            }}
            onError={() => {
              setIsError(true);
              setIsLoaded(false);
            }}
          />
        )}

        {/* Side Navigation Arrows */}
        {hasPrev && (
          <button
            type="button"
            className="lb-nav lb-nav-prev"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(currentIndex - 1);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Previous image"
            title="Previous image (←)"
          >
            <ChevronLeft size={26} />
          </button>
        )}

        {hasNext && (
          <button
            type="button"
            className="lb-nav lb-nav-next"
            onClick={(e) => {
              e.stopPropagation();
              onNavigate(currentIndex + 1);
            }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label="Next image"
            title="Next image (→)"
          >
            <ChevronRight size={26} />
          </button>
        )}
      </div>

      {/* Bottom Zoom Controls Bar */}
      <div className="lightbox-bottombar">
        <div className="zoom-dock" role="toolbar" aria-label="Zoom controls">
          <button
            type="button"
            className="lb-btn"
            onClick={() => zoomToCenter(view.scale / ZOOM_STEP)}
            disabled={view.scale <= getScaleBounds(fitScale).min + 0.001}
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <ZoomOut size={17} />
          </button>

          <span className="zoom-readout tabular" aria-live="polite">
            {zoomPercent}%
          </span>

          <button
            type="button"
            className="lb-btn"
            onClick={() => zoomToCenter(view.scale * ZOOM_STEP)}
            disabled={view.scale >= getScaleBounds(fitScale).max - 0.001}
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <ZoomIn size={17} />
          </button>

          <span className="dock-divider" aria-hidden="true" />

          <button
            type="button"
            className={`lb-pill${isAtFit ? ' is-active' : ''}`}
            onClick={resetToFit}
            title="Fit to screen (0)"
          >
            <Scan size={14} aria-hidden="true" />
            <span>Fit</span>
          </button>

          <button
            type="button"
            className={`lb-pill${isAtActual ? ' is-active' : ''}`}
            onClick={setActualSize}
            title="Actual 1:1 native pixel size (1)"
          >
            1:1
          </button>

          <span className="dock-divider" aria-hidden="true" />

          <button
            type="button"
            className={`lb-btn${showChecker ? ' is-active' : ''}`}
            onClick={() => setShowChecker((v) => !v)}
            title="Toggle transparency checkerboard"
            aria-label="Toggle transparency checkerboard"
            aria-pressed={showChecker}
          >
            <Grid size={16} />
          </button>

          <button
            type="button"
            className={`lb-btn${pixelated ? ' is-active' : ''}`}
            onClick={() => setPixelated((v) => !v)}
            title={
              pixelated
                ? 'Nearest-neighbor pixels (crisp)'
                : 'Smooth rendering (click for crisp pixels)'
            }
            aria-label="Toggle crisp pixelated rendering"
            aria-pressed={pixelated}
          >
            <Sparkles size={16} />
          </button>
        </div>

        <p className="lightbox-hint hide-mobile">
          Scroll or pinch to zoom · Drag to pan · Double-click to toggle 1:1 · ←/→ to navigate
        </p>
      </div>
    </dialog>
  );
}
