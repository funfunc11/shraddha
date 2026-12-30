import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Grid,
  Maximize,
  Minimize,
  RotateCcw,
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

type FullscreenDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => Promise<void> | void;
};

type FullscreenElement = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
};

const ZOOM_STEP = 1.25;
const MIN_ABSOLUTE_SCALE = 0.05;
const MAX_SCALE_MULTIPLIER = 8;
const MAX_BASE_DIMENSION = 4096;

function getFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const doc = document as FullscreenDocument;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

function isFullscreenSupported(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as FullscreenDocument;
  const el = doc.documentElement as FullscreenElement;
  const enabled = doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled ?? true;
  return Boolean(enabled && (el.requestFullscreen || el.webkitRequestFullscreen));
}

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
  const [isMaximized, setIsMaximized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showChecker, setShowChecker] = useState(false);
  const [pixelated, setPixelated] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);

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
  const startedOnBackdropRef = useRef(false);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const image = images[currentIndex];
  const isGif = image.format.toUpperCase() === 'GIF';
  const url =
    image.srcUrl ??
    buildImageUrl(image.relativePath, `${image.size}-${image.modifiedAt}`);
  const displayUrl =
    isGif && replayNonce > 0
      ? `${url}${url.includes('?') ? '&' : '?'}replay=${replayNonce}`
      : url;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex < images.length - 1;
  const isExpanded = isFullscreen || isMaximized;

  const viewRef = useRef(view);
  viewRef.current = view;
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;
  const naturalSizeRef = useRef(naturalSize);
  naturalSizeRef.current = naturalSize;
  const isExpandedRef = useRef(isExpanded);
  isExpandedRef.current = isExpanded;
  const activeImageRef = useRef(image);
  activeImageRef.current = image;
  const hasInitializedViewRef = useRef(false);

  const computeFitScale = useCallback((w: number, h: number): number => {
    const stage = stageRef.current;
    if (!stage || w <= 0 || h <= 0) return 1;
    const rect = stage.getBoundingClientRect();
    const pad = isExpandedRef.current ? 8 : 48;
    const availW = Math.max(rect.width - pad, 64);
    const availH = Math.max(rect.height - pad, 64);
    // Cap initial fit at 100% for raster images so they aren't artificially upscaled.
    const next = Math.min(availW / w, availH / h, 1);
    return Number.isFinite(next) && next > 0 ? next : 1;
  }, []);

  const getScaleBounds = useCallback((currentFit: number) => {
    const safeFit = Number.isFinite(currentFit) && currentFit > 0 ? currentFit : 1;
    return {
      min: Math.min(safeFit * 0.5, MIN_ABSOLUTE_SCALE),
      max: Math.max(8, safeFit * MAX_SCALE_MULTIPLIER),
    };
  }, []);

  const clampScale = useCallback(
    (nextScale: number, currentFit = fitScaleRef.current) => {
      const { min, max } = getScaleBounds(currentFit);
      if (!Number.isFinite(nextScale)) return currentFit;
      return Math.min(max, Math.max(min, nextScale));
    },
    [getScaleBounds],
  );

  const clampPan = useCallback(
    (
      panX: number,
      panY: number,
      scale: number,
      size = naturalSizeRef.current,
    ) => {
      const stage = stageRef.current;
      if (!stage || !size || !Number.isFinite(scale)) {
        return { panX: 0, panY: 0 };
      }
      const rect = stage.getBoundingClientRect();
      const scaledW = size.w * scale;
      const scaledH = size.h * scale;
      const marginX = Math.min(80, rect.width * 0.2);
      const marginY = Math.min(80, rect.height * 0.2);
      const maxPanX =
        scaledW <= rect.width ? 0 : (scaledW - rect.width) / 2 + marginX;
      const maxPanY =
        scaledH <= rect.height ? 0 : (scaledH - rect.height) / 2 + marginY;

      const safeX = Number.isFinite(panX) ? panX : 0;
      const safeY = Number.isFinite(panY) ? panY : 0;
      return {
        panX: Math.min(maxPanX, Math.max(-maxPanX, safeX)),
        panY: Math.min(maxPanY, Math.max(-maxPanY, safeY)),
      };
    },
    [],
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
      const fsEl = getFullscreenElement();
      if (fsEl) {
        const doc = document as FullscreenDocument;
        const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
        if (exit) {
          Promise.resolve(exit.call(doc)).catch(() => {});
        }
      }
      if (dialog.open) {
        dialog.close();
      }
    };
  }, []);

  // Reset state only when active image ID changes (never when parent updates dimensions)
  useEffect(() => {
    const currentImg = activeImageRef.current;
    setIsError(false);
    setPixelated(false);
    setReplayNonce(0);
    hasInitializedViewRef.current = false;
    pointersRef.current.clear();
    pinchRef.current = null;
    dragStartRef.current = null;
    startedOnBackdropRef.current = false;
    setIsDragging(false);

    const imgEl = imageRef.current;
    if (imgEl && imgEl.complete && imgEl.naturalWidth > 0 && imgEl.naturalHeight > 0) {
      const w = imgEl.naturalWidth;
      const h = imgEl.naturalHeight;
      const nextFit = computeFitScale(w, h);
      setNaturalSize({ w, h });
      setFitScale(nextFit);
      setView({ scale: nextFit, panX: 0, panY: 0 });
      setIsLoaded(true);
      hasInitializedViewRef.current = true;
      return;
    }

    setIsLoaded(false);
    const initialW = currentImg.width;
    const initialH = currentImg.height;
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
  }, [image.id, computeFitScale]);

  // Track native Fullscreen API changes (including Safari/WebKit prefix)
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(getFullscreenElement()));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
    };
  }, []);

  // Re-fit when switching between normal and fullscreen/maximized modes
  useEffect(() => {
    const size = naturalSizeRef.current;
    if (!size) return;
    const frame = requestAnimationFrame(() => {
      const nextFit = computeFitScale(size.w, size.h);
      const prevFit = fitScaleRef.current;
      const wasAtFit = Math.abs(viewRef.current.scale - prevFit) < 0.01;
      setFitScale(nextFit);
      if (wasAtFit) {
        setView({ scale: nextFit, panX: 0, panY: 0 });
      } else {
        setView((prev) => {
          const clamped = clampPan(prev.panX, prev.panY, prev.scale, size);
          return { ...prev, ...clamped };
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isExpanded, computeFitScale, clampPan]);

  // Recalculate fit scale when viewport resizes (preserving zoom if user zoomed in)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !naturalSize) return;

    const observer = new ResizeObserver(() => {
      const newFit = computeFitScale(naturalSize.w, naturalSize.h);
      const prevFit = fitScaleRef.current;
      const wasAtFit = Math.abs(viewRef.current.scale - prevFit) < 0.01;
      setFitScale(newFit);
      if (wasAtFit) {
        setView({ scale: newFit, panX: 0, panY: 0 });
      } else {
        setView((prev) => {
          const clamped = clampPan(prev.panX, prev.panY, prev.scale, naturalSize);
          return { ...prev, ...clamped };
        });
      }
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [naturalSize, computeFitScale, clampPan]);

  const zoomAroundPoint = useCallback(
    (targetScale: number, clientX: number, clientY: number) => {
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const currentFit = fitScaleRef.current;

      setView((prev) => {
        const nextScale = clampScale(targetScale, currentFit);
        if (nextScale === prev.scale || prev.scale <= 0) return prev;
        const ratio = nextScale / prev.scale;
        const offsetX = clientX - centerX;
        const offsetY = clientY - centerY;
        const rawPanX = offsetX - (offsetX - prev.panX) * ratio;
        const rawPanY = offsetY - (offsetY - prev.panY) * ratio;

        if (nextScale <= currentFit + 0.001) {
          return { scale: nextScale, panX: 0, panY: 0 };
        }
        const clamped = clampPan(rawPanX, rawPanY, nextScale);
        return { scale: nextScale, panX: clamped.panX, panY: clamped.panY };
      });
    },
    [clampScale, clampPan],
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
    setView({ scale: fitScaleRef.current, panX: 0, panY: 0 });
  }, []);

  const setActualSize = useCallback(() => {
    setView({ scale: 1, panX: 0, panY: 0 });
  }, []);

  const toggleDoubleClickZoom = useCallback(
    (clientX: number, clientY: number) => {
      const current = viewRef.current;
      const currentFit = fitScaleRef.current;
      const atFit = Math.abs(current.scale - currentFit) < 0.02;
      if (atFit) {
        // Jump to 100% native pixels (or 200% if image already fits at 100%)
        const target = currentFit < 0.9 ? 1 : 2;
        zoomAroundPoint(target, clientX, clientY);
      } else {
        resetToFit();
      }
    },
    [zoomAroundPoint, resetToFit],
  );

  // Uses document.documentElement (NOT <dialog>, which throws TypeError in Chromium).
  // Falls back gracefully to immersive maximized viewport mode if Fullscreen API is unavailable/blocked.
  const toggleMaximize = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const root = doc.documentElement as FullscreenElement;

    if (getFullscreenElement()) {
      const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
      if (exit) {
        try {
          await exit.call(doc);
        } catch {
          // Ignore exit errors and reset local state
        }
      }
      setIsFullscreen(false);
      setIsMaximized(false);
      return;
    }

    if (isMaximized) {
      setIsMaximized(false);
      return;
    }

    if (isFullscreenSupported()) {
      const req = root.requestFullscreen ?? root.webkitRequestFullscreen;
      if (req) {
        try {
          await req.call(root);
          return;
        } catch {
          // Blocked by browser policy or embedded iframe — fall back below
        }
      }
    }

    setIsMaximized(true);
  }, [isMaximized]);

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
          void toggleMaximize();
          break;
        case 'r':
        case 'R':
          if (isGif) {
            e.preventDefault();
            setReplayNonce((n) => n + 1);
          }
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
    isGif,
    onNavigate,
    zoomToCenter,
    resetToFit,
    setActualSize,
    toggleMaximize,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only handle primary mouse button or touch/pen
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;

    // Capture whether pointer started on empty backdrop BEFORE setPointerCapture retargets events
    if (pointersRef.current.size === 0) {
      startedOnBackdropRef.current = e.target === stage;
    }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic or unsupported pointer capture errors
    }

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
      startedOnBackdropRef.current = false;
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
      if (viewRef.current.scale > fitScaleRef.current + 0.005) {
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
      const ratio = pinch.scale > 0 ? nextScale / pinch.scale : 1;
      const offsetX = pinch.midX - centerX;
      const offsetY = pinch.midY - centerY;
      const rawPanX = offsetX - (offsetX - pinch.panX) * ratio + (midX - pinch.midX);
      const rawPanY = offsetY - (offsetY - pinch.panY) * ratio + (midY - pinch.midY);
      const clamped = clampPan(rawPanX, rawPanY, nextScale);

      setView({ scale: nextScale, panX: clamped.panX, panY: clamped.panY });
      return;
    }

    const start = dragStartRef.current;
    if (
      pointersRef.current.size === 1 &&
      start &&
      viewRef.current.scale > fitScaleRef.current + 0.005
    ) {
      // Compute pan coordinates synchronously so batched React updaters never read cleared refs
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      const rawPanX = start.panX + dx;
      const rawPanY = start.panY + dy;
      setView((prev) => {
        const clamped = clampPan(rawPanX, rawPanY, prev.scale);
        return {
          ...prev,
          panX: clamped.panX,
          panY: clamped.panY,
        };
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (stage) {
      try {
        if (stage.hasPointerCapture(e.pointerId)) {
          stage.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }
    }

    const start = dragStartRef.current;
    const moved = start ? Math.hypot(e.clientX - start.x, e.clientY - start.y) : 99;
    const wasBackdropClick = startedOnBackdropRef.current;

    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
      startedOnBackdropRef.current = false;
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
        e.type === 'pointerup' &&
        e.pointerType === 'mouse' &&
        moved < 5 &&
        wasBackdropClick
      ) {
        // Clicking empty backdrop (not the image itself) closes the lightbox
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

  // Keep the DOM element sized at base natural dimensions (capped to avoid GPU texture OOM)
  // and apply zoom strictly via GPU-accelerated transform scale().
  const baseScale = naturalSize
    ? Math.min(1, MAX_BASE_DIMENSION / Math.max(naturalSize.w, naturalSize.h, 1))
    : 1;
  const baseWidth = naturalSize ? naturalSize.w * baseScale : undefined;
  const baseHeight = naturalSize ? naturalSize.h * baseScale : undefined;
  const cssScale = baseScale > 0 ? view.scale / baseScale : view.scale;

  return (
    <dialog
      ref={dialogRef}
      className={`lightbox${isExpanded ? ' is-maximized' : ''}`}
      aria-label={`Image viewer: ${image.name}`}
      onCancel={(e) => {
        e.preventDefault();
        if (getFullscreenElement()) {
          return;
        }
        if (isMaximized) {
          setIsMaximized(false);
          return;
        }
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
            <span>
              {isGif && image.animated ? 'GIF · Animated' : image.format}
            </span>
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
          <button
            type="button"
            className={`lb-btn${isExpanded ? ' is-active' : ''}`}
            onClick={() => void toggleMaximize()}
            title={isExpanded ? 'Exit maximize (F)' : 'Maximize image (F)'}
            aria-label={isExpanded ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-pressed={isExpanded}
          >
            {isExpanded ? <Minimize size={17} /> : <Maximize size={17} />}
          </button>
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
            src={displayUrl}
            alt={stripExtension(image.name)}
            draggable={false}
            decoding={isGif ? 'auto' : 'sync'}
            loading="eager"
            className={`lightbox-image${isLoaded ? ' is-loaded' : ''}${showChecker ? ' has-checker' : ''}${pixelated ? ' is-pixelated' : ''}`}
            style={{
              width: baseWidth ? `${baseWidth}px` : undefined,
              height: baseHeight ? `${baseHeight}px` : undefined,
              transform: `translate3d(${view.panX}px, ${view.panY}px, 0) scale(${cssScale})`,
            }}
            onLoad={(e) => {
              const el = e.currentTarget;
              const fallback = activeImageRef.current;
              const w = el.naturalWidth || fallback.width || 1000;
              const h = el.naturalHeight || fallback.height || 1000;
              if (!hasInitializedViewRef.current) {
                const nextFit = computeFitScale(w, h);
                setNaturalSize({ w, h });
                setFitScale(nextFit);
                setView({ scale: nextFit, panX: 0, panY: 0 });
                hasInitializedViewRef.current = true;
              }
              setIsError(false);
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

          {isGif && (
            <button
              type="button"
              className="lb-btn"
              onClick={() => setReplayNonce((n) => n + 1)}
              title="Replay GIF from start (R)"
              aria-label="Replay GIF from start"
            >
              <RotateCcw size={16} />
            </button>
          )}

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
          {isGif
            ? 'Scroll or pinch to zoom · Drag to pan · Double-click to toggle 1:1 · R to replay GIF · F to maximize'
            : 'Scroll or pinch to zoom · Drag to pan · Double-click to toggle 1:1 · F to maximize · ←/→ to navigate'}
        </p>
      </div>
    </dialog>
  );
}
