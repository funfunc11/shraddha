import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Film,
  FlipHorizontal2,
  Grid,
  Info,
  Keyboard,
  Link2,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Repeat,
  RotateCcw,
  RotateCw,
  Scan,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Star,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { ImageItem, MediaAdjustments } from '../types';
import {
  buildImageUrl,
  formatAspectRatio,
  formatBytes,
  formatDate,
  formatDateTime,
  formatDuration,
  formatMegapixels,
  isVideoItem,
  stripExtension,
} from '../utils/format';
import { Toast } from './Toast';

interface LightboxProps {
  images: ImageItem[];
  currentIndex: number;
  isFavorite: boolean;
  favorites: Set<string>;
  onToggleFavorite: (id: string) => void;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onOpenShortcuts: () => void;
  onMediaMetadata?: (
    id: string,
    width: number,
    height: number,
    duration?: number | null,
  ) => void;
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
const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2] as const;
const SLIDESHOW_INTERVAL_MS = 4000;
const CHROME_IDLE_MS = 2600;
const FRAME_STEP_SECONDS = 1 / 30;
const MINIMAP_MAX_SIZE = 136;

const DEFAULT_ADJUSTMENTS: MediaAdjustments = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  invert: false,
};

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

function isPiPSupported(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(
    'pictureInPictureEnabled' in document &&
      document.pictureInPictureEnabled &&
      'requestPictureInPicture' in HTMLVideoElement.prototype,
  );
}

function buildFilterCss(adj: MediaAdjustments): string | undefined {
  const isDefault =
    adj.brightness === 100 &&
    adj.contrast === 100 &&
    adj.saturation === 100 &&
    !adj.invert;
  if (isDefault) return undefined;
  return `brightness(${adj.brightness}%) contrast(${adj.contrast}%) saturate(${adj.saturation}%)${adj.invert ? ' invert(1)' : ''}`;
}

export function Lightbox({
  images,
  currentIndex,
  isFavorite,
  favorites,
  onToggleFavorite,
  onClose,
  onNavigate,
  onOpenShortcuts,
  onMediaMetadata,
}: LightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const filmstripActiveRef = useRef<HTMLButtonElement>(null);
  const minimapRef = useRef<HTMLDivElement>(null);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [fitScale, setFitScale] = useState(1);
  const [view, setView] = useState<ViewState>({ scale: 1, panX: 0, panY: 0 });
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [isLoaded, setIsLoaded] = useState(false);
  const [isError, setIsError] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [showChecker, setShowChecker] = useState(false);
  const [pixelated, setPixelated] = useState(false);
  const [replayNonce, setReplayNonce] = useState(0);

  // Transform & inspector state
  const [rotation, setRotation] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [adjustments, setAdjustments] = useState<MediaAdjustments>(DEFAULT_ADJUSTMENTS);
  const [showInspector, setShowInspector] = useState(false);
  const [showFilmstrip, setShowFilmstrip] = useState(false);
  const [isSlideshow, setIsSlideshow] = useState(false);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Video playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isLooping, setIsLooping] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<number>(1);
  const [isPiP, setIsPiP] = useState(false);
  const [seekHover, setSeekHover] = useState<{ time: number; pct: number } | null>(null);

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
  const isHoveringChromeRef = useRef(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const minimapDraggingRef = useRef(false);

  const image = images[currentIndex];
  const isVideo = isVideoItem(image);
  const isGif = !isVideo && image.format.toUpperCase() === 'GIF';
  const isWebm = isVideo && image.format.toUpperCase() === 'WEBM';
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
  const isQuarterTurn = rotation === 90 || rotation === 270;
  const hasCustomAdjustments =
    adjustments.brightness !== 100 ||
    adjustments.contrast !== 100 ||
    adjustments.saturation !== 100 ||
    adjustments.invert;
  const hasTransforms = rotation !== 0 || flipX;
  const filterCss = buildFilterCss(adjustments);

  const viewRef = useRef(view);
  viewRef.current = view;
  const fitScaleRef = useRef(fitScale);
  fitScaleRef.current = fitScale;
  const naturalSizeRef = useRef(naturalSize);
  naturalSizeRef.current = naturalSize;
  const isExpandedRef = useRef(isExpanded);
  isExpandedRef.current = isExpanded;
  const isQuarterTurnRef = useRef(isQuarterTurn);
  isQuarterTurnRef.current = isQuarterTurn;
  const activeImageRef = useRef(image);
  activeImageRef.current = image;
  const hasInitializedViewRef = useRef(false);
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2100);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, []);

  const getEffectiveSize = useCallback(
    (size = naturalSizeRef.current, quarterTurn = isQuarterTurnRef.current) => {
      if (!size) return null;
      return quarterTurn ? { w: size.h, h: size.w } : size;
    },
    [],
  );

  const computeFitScale = useCallback(
    (w: number, h: number, quarterTurn = isQuarterTurnRef.current): number => {
      const stage = stageRef.current;
      if (!stage || w <= 0 || h <= 0) return 1;
      const effW = quarterTurn ? h : w;
      const effH = quarterTurn ? w : h;
      const rect = stage.getBoundingClientRect();
      const pad = isExpandedRef.current ? 8 : 48;
      const availW = Math.max(rect.width - pad, 64);
      const availH = Math.max(rect.height - pad, 64);
      const next = Math.min(availW / effW, availH / effH, 1);
      return Number.isFinite(next) && next > 0 ? next : 1;
    },
    [],
  );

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
      quarterTurn = isQuarterTurnRef.current,
    ) => {
      const stage = stageRef.current;
      const eff = getEffectiveSize(size, quarterTurn);
      if (!stage || !eff || !Number.isFinite(scale)) {
        return { panX: 0, panY: 0 };
      }
      const rect = stage.getBoundingClientRect();
      const scaledW = eff.w * scale;
      const scaledH = eff.h * scale;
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
    [getEffectiveSize],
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

  // Reset state only when active media ID changes
  useEffect(() => {
    const currentImg = activeImageRef.current;
    setIsError(false);
    setPixelated(false);
    setReplayNonce(0);
    setRotation(0);
    setFlipX(false);
    setIsPlaying(false);
    setCurrentTime(0);
    setIsPiP(false);
    setSeekHover(null);
    setDuration(
      currentImg.duration && Number.isFinite(currentImg.duration)
        ? currentImg.duration
        : 0,
    );
    hasInitializedViewRef.current = false;
    pointersRef.current.clear();
    pinchRef.current = null;
    dragStartRef.current = null;
    startedOnBackdropRef.current = false;
    setIsDragging(false);

    const vidEl = videoRef.current;
    const imgEl = imageRef.current;
    if (isVideo && vidEl) {
      vidEl.playbackRate = playbackRateRef.current;
      vidEl.volume = volumeRef.current;
      if (vidEl.readyState >= 1 && vidEl.videoWidth > 0 && vidEl.videoHeight > 0) {
        const w = vidEl.videoWidth;
        const h = vidEl.videoHeight;
        const nextFit = computeFitScale(w, h, false);
        setNaturalSize({ w, h });
        setFitScale(nextFit);
        setView({ scale: nextFit, panX: 0, panY: 0 });
        if (Number.isFinite(vidEl.duration) && vidEl.duration > 0) {
          setDuration(vidEl.duration);
        }
        setIsLoaded(true);
        hasInitializedViewRef.current = true;
        return;
      }
    } else if (
      !isVideo &&
      imgEl &&
      imgEl.complete &&
      imgEl.naturalWidth > 0 &&
      imgEl.naturalHeight > 0
    ) {
      const w = imgEl.naturalWidth;
      const h = imgEl.naturalHeight;
      const nextFit = computeFitScale(w, h, false);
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
      const nextFit = computeFitScale(initialW, initialH, false);
      setNaturalSize({ w: initialW, h: initialH });
      setFitScale(nextFit);
      setView({ scale: nextFit, panX: 0, panY: 0 });
    } else {
      setNaturalSize(null);
      setFitScale(1);
      setView({ scale: 1, panX: 0, panY: 0 });
    }
  }, [image.id, isVideo, computeFitScale]);

  // Keep filmstrip scrolled to active thumbnail
  useEffect(() => {
    if (!showFilmstrip) return;
    filmstripActiveRef.current?.scrollIntoView({
      behavior: 'smooth',
      inline: 'center',
      block: 'nearest',
    });
  }, [showFilmstrip, currentIndex]);

  // Sync playback rate & volume
  useEffect(() => {
    const vid = videoRef.current;
    if (!isVideo || !vid) return;
    vid.playbackRate = playbackRate;
    vid.volume = volume;
  }, [isVideo, image.id, playbackRate, volume]);

  // Autoplay video cleanly on open / navigate
  useEffect(() => {
    if (!isVideo) return;
    const vid = videoRef.current;
    if (!vid) return;

    let cancelled = false;
    const attemptPlay = async () => {
      try {
        await vid.play();
      } catch (err) {
        if (cancelled) return;
        if ((err as DOMException)?.name === 'NotAllowedError' && !vid.muted) {
          vid.muted = true;
          setIsMuted(true);
          try {
            await vid.play();
          } catch {
            // Stay paused if browser still blocks playback
          }
        }
      }
    };
    void attemptPlay();

    const onEnterPiP = () => setIsPiP(true);
    const onLeavePiP = () => setIsPiP(false);
    vid.addEventListener('enterpictureinpicture', onEnterPiP);
    vid.addEventListener('leavepictureinpicture', onLeavePiP);

    return () => {
      cancelled = true;
      vid.removeEventListener('enterpictureinpicture', onEnterPiP);
      vid.removeEventListener('leavepictureinpicture', onLeavePiP);
      vid.pause();
    };
  }, [image.id, isVideo]);

  // Track native Fullscreen API changes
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

  // Auto-hide chrome in fullscreen / maximized mode after idle
  const resetChromeIdleTimer = useCallback(() => {
    setChromeHidden(false);
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (!isExpanded || showInspector || isHoveringChromeRef.current) return;
    idleTimerRef.current = setTimeout(() => {
      if (!isHoveringChromeRef.current) {
        setChromeHidden(true);
      }
    }, CHROME_IDLE_MS);
  }, [isExpanded, showInspector]);

  useEffect(() => {
    if (!isExpanded || showInspector) {
      setChromeHidden(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      return;
    }
    resetChromeIdleTimer();
    return () => {
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    };
  }, [isExpanded, showInspector, resetChromeIdleTimer]);

  // Slideshow timer (images auto-advance after interval; videos advance on onEnded)
  useEffect(() => {
    if (!isSlideshow || isVideo || images.length <= 1) return;
    const timer = setTimeout(() => {
      onNavigate((currentIndex + 1) % images.length);
    }, SLIDESHOW_INTERVAL_MS);
    return () => clearTimeout(timer);
  }, [isSlideshow, isVideo, currentIndex, images.length, onNavigate]);

  // Re-fit when switching between normal, expanded, inspector, filmstrip, or rotated modes
  useEffect(() => {
    const size = naturalSizeRef.current;
    if (!size) return;
    const frame = requestAnimationFrame(() => {
      const nextFit = computeFitScale(size.w, size.h, isQuarterTurn);
      const prevFit = fitScaleRef.current;
      const wasAtFit = Math.abs(viewRef.current.scale - prevFit) < 0.015;
      setFitScale(nextFit);
      if (wasAtFit) {
        setView({ scale: nextFit, panX: 0, panY: 0 });
      } else {
        setView((prev) => {
          const clamped = clampPan(prev.panX, prev.panY, prev.scale, size, isQuarterTurn);
          return { ...prev, ...clamped };
        });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [isExpanded, isQuarterTurn, showInspector, showFilmstrip, computeFitScale, clampPan]);

  // Track stage size & recalculate fit on viewport resize
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect ?? stage.getBoundingClientRect();
      setStageSize({ w: rect.width, h: rect.height });
      const size = naturalSizeRef.current;
      if (!size) return;
      const newFit = computeFitScale(size.w, size.h);
      const prevFit = fitScaleRef.current;
      const wasAtFit = Math.abs(viewRef.current.scale - prevFit) < 0.015;
      setFitScale(newFit);
      if (wasAtFit) {
        setView({ scale: newFit, panX: 0, panY: 0 });
      } else {
        setView((prev) => {
          const clamped = clampPan(prev.panX, prev.panY, prev.scale, size);
          return { ...prev, ...clamped };
        });
      }
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [computeFitScale, clampPan]);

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
        const target = currentFit < 0.9 ? 1 : 2;
        zoomAroundPoint(target, clientX, clientY);
      } else {
        resetToFit();
      }
    },
    [zoomAroundPoint, resetToFit],
  );

  const rotateBy = useCallback((deltaDeg: number) => {
    setRotation((prev) => (prev + deltaDeg + 360) % 360);
  }, []);

  const toggleMaximize = useCallback(async () => {
    const doc = document as FullscreenDocument;
    const root = doc.documentElement as FullscreenElement;

    if (getFullscreenElement()) {
      const exit = doc.exitFullscreen ?? doc.webkitExitFullscreen;
      if (exit) {
        try {
          await exit.call(doc);
        } catch {
          // Ignore exit errors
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
          // Fall back to immersive viewport maximize
        }
      }
    }

    setIsMaximized(true);
  }, [isMaximized]);

  const togglePlayPause = useCallback(() => {
    const vid = videoRef.current;
    if (!isVideo || !vid) return;
    if (vid.paused || vid.ended) {
      if (vid.ended) vid.currentTime = 0;
      void vid.play().catch(() => {});
    } else {
      vid.pause();
    }
  }, [isVideo]);

  const restartVideo = useCallback(() => {
    const vid = videoRef.current;
    if (!isVideo || !vid) return;
    vid.currentTime = 0;
    setCurrentTime(0);
    void vid.play().catch(() => {});
  }, [isVideo]);

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const vid = videoRef.current;
      if (!isVideo || !vid) return;
      const maxTime = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
      const next = Math.min(maxTime, Math.max(0, vid.currentTime + deltaSeconds));
      vid.currentTime = next;
      setCurrentTime(next);
    },
    [isVideo],
  );

  const stepFrame = useCallback(
    (direction: -1 | 1) => {
      const vid = videoRef.current;
      if (!isVideo || !vid) return;
      if (!vid.paused) vid.pause();
      seekBy(direction * FRAME_STEP_SECONDS);
    },
    [isVideo, seekBy],
  );

  const toggleMute = useCallback(() => {
    const vid = videoRef.current;
    setIsMuted((prev) => {
      const next = !prev;
      if (vid) vid.muted = next;
      return next;
    });
  }, []);

  const cyclePlaybackRate = useCallback(() => {
    setPlaybackRate((prev) => {
      const idx = PLAYBACK_RATES.indexOf(prev as (typeof PLAYBACK_RATES)[number]);
      return PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    });
  }, []);

  const togglePiP = useCallback(async () => {
    const vid = videoRef.current;
    if (!vid || !isPiPSupported()) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await vid.requestPictureInPicture();
      }
    } catch {
      showToast('Picture-in-Picture unavailable');
    }
  }, [showToast]);

  const captureVideoFrame = useCallback(() => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth <= 0 || vid.videoHeight <= 0) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = vid.videoWidth;
      canvas.height = vid.videoHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      const ts = vid.currentTime.toFixed(2).replace('.', 's');
      a.href = dataUrl;
      a.download = `${stripExtension(image.name)}-frame-${ts}.png`;
      a.click();
      showToast(`Frame saved at ${formatDuration(vid.currentTime) ?? '0:00'}`);
    } catch {
      showToast('Cannot capture frame (cross-origin media)');
    }
  }, [image.name, showToast]);

  const copyShareLink = useCallback(async () => {
    try {
      const shareUrl = window.location.href;
      await navigator.clipboard.writeText(shareUrl);
      showToast('Direct link copied');
    } catch {
      showToast('Could not copy link');
    }
  }, [showToast]);

  const copyFilename = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(image.relativePath);
      showToast('File path copied');
    } catch {
      showToast('Could not copy path');
    }
  }, [image.relativePath, showToast]);

  // Native non-passive wheel listener for smooth cursor-centered zoom
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      resetChromeIdleTimer();
      const delta = -e.deltaY;
      const factor = Math.exp(delta * (e.ctrlKey ? 0.01 : 0.0022));
      zoomAroundPoint(viewRef.current.scale * factor, e.clientX, e.clientY);
    };

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [zoomAroundPoint, resetChromeIdleTimer]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      ) {
        return;
      }
      resetChromeIdleTimer();
      const isInteractiveElement =
        e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement;

      switch (e.key) {
        case 'ArrowLeft':
          if (isVideo && e.shiftKey) {
            e.preventDefault();
            seekBy(-5);
          } else if (hasPrev) {
            e.preventDefault();
            onNavigate(currentIndex - 1);
          }
          break;
        case 'ArrowRight':
          if (isVideo && e.shiftKey) {
            e.preventDefault();
            seekBy(5);
          } else if (hasNext) {
            e.preventDefault();
            onNavigate(currentIndex + 1);
          }
          break;
        case ',':
          if (isVideo) {
            e.preventDefault();
            stepFrame(-1);
          }
          break;
        case '.':
          if (isVideo) {
            e.preventDefault();
            stepFrame(1);
          }
          break;
        case ' ':
          if (isVideo && !isInteractiveElement) {
            e.preventDefault();
            togglePlayPause();
          }
          break;
        case 'k':
        case 'K':
          if (isVideo) {
            e.preventDefault();
            togglePlayPause();
          }
          break;
        case 'm':
        case 'M':
          if (isVideo) {
            e.preventDefault();
            toggleMute();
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
        case 'i':
        case 'I':
          e.preventDefault();
          setShowInspector((v) => !v);
          break;
        case 't':
        case 'T':
          e.preventDefault();
          setShowFilmstrip((v) => !v);
          break;
        case 's':
        case 'S':
          if (images.length > 1) {
            e.preventDefault();
            setIsSlideshow((v) => {
              const next = !v;
              showToast(next ? 'Slideshow started' : 'Slideshow paused');
              return next;
            });
          }
          break;
        case '[':
          e.preventDefault();
          rotateBy(-90);
          break;
        case ']':
          e.preventDefault();
          rotateBy(90);
          break;
        case 'h':
        case 'H':
          e.preventDefault();
          setFlipX((v) => !v);
          break;
        case 'r':
        case 'R':
          if (isVideo) {
            e.preventDefault();
            restartVideo();
          } else if (isGif) {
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
    images.length,
    hasPrev,
    hasNext,
    isGif,
    isVideo,
    onNavigate,
    zoomToCenter,
    resetToFit,
    setActualSize,
    toggleMaximize,
    togglePlayPause,
    restartVideo,
    seekBy,
    stepFrame,
    toggleMute,
    rotateBy,
    resetChromeIdleTimer,
    showToast,
  ]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    resetChromeIdleTimer();
    const stage = stageRef.current;
    if (!stage) return;

    if (pointersRef.current.size === 0) {
      startedOnBackdropRef.current = e.target === stage;
    }

    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    try {
      stage.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture errors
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
    resetChromeIdleTimer();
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
        onClose();
      }
    }
  };

  // Minimap click/drag panning
  const panFromMinimap = (clientX: number, clientY: number) => {
    const mm = minimapRef.current;
    const eff = getEffectiveSize();
    if (!mm || !eff) return;
    const rect = mm.getBoundingClientRect();
    const nx = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    const ny = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
    const scaledW = eff.w * viewRef.current.scale;
    const scaledH = eff.h * viewRef.current.scale;
    const targetPanX = (0.5 - nx) * scaledW;
    const targetPanY = (0.5 - ny) * scaledH;
    const clamped = clampPan(targetPanX, targetPanY, viewRef.current.scale);
    setView((prev) => ({ ...prev, panX: clamped.panX, panY: clamped.panY }));
  };

  const zoomPercent = Math.round(view.scale * 100);
  const isAtFit = Math.abs(view.scale - fitScale) < 0.008;
  const isAtActual = Math.abs(view.scale - 1) < 0.008;
  const canPan = view.scale > fitScale + 0.005;
  const mpLabel = naturalSize
    ? formatMegapixels(naturalSize.w, naturalSize.h)
    : null;
  const aspectRatioLabel = naturalSize
    ? formatAspectRatio(naturalSize.w, naturalSize.h)
    : null;

  const baseScale = naturalSize
    ? Math.min(1, MAX_BASE_DIMENSION / Math.max(naturalSize.w, naturalSize.h, 1))
    : 1;
  const baseWidth = naturalSize ? naturalSize.w * baseScale : undefined;
  const baseHeight = naturalSize ? naturalSize.h * baseScale : undefined;
  const cssScale = baseScale > 0 ? view.scale / baseScale : view.scale;
  const durationLabel = formatDuration(duration > 0 ? duration : image.duration);
  const currentTimeLabel = formatDuration(currentTime) ?? '0:00';
  const progressPercent =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  const mediaTransform = `translate3d(${view.panX}px, ${view.panY}px, 0) scale(${cssScale}) rotate(${rotation}deg) scaleX(${flipX ? -1 : 1})`;

  // Minimap geometry
  const effSize = getEffectiveSize();
  const showMinimap =
    Boolean(effSize && isLoaded && !isError && stageSize.w > 0 && stageSize.h > 0) &&
    view.scale > fitScale * 1.18 &&
    Boolean(effSize && (effSize.w * view.scale > stageSize.w + 8 || effSize.h * view.scale > stageSize.h + 8));

  let minimapW = 0;
  let minimapH = 0;
  let vpLeftPct = 0;
  let vpTopPct = 0;
  let vpWidthPct = 100;
  let vpHeightPct = 100;
  if (showMinimap && effSize) {
    const ratio = effSize.w / effSize.h;
    if (ratio >= 1) {
      minimapW = MINIMAP_MAX_SIZE;
      minimapH = Math.max(48, Math.round(MINIMAP_MAX_SIZE / ratio));
    } else {
      minimapH = MINIMAP_MAX_SIZE;
      minimapW = Math.max(48, Math.round(MINIMAP_MAX_SIZE * ratio));
    }
    const scaledW = effSize.w * view.scale;
    const scaledH = effSize.h * view.scale;
    vpWidthPct = Math.min(100, (stageSize.w / scaledW) * 100);
    vpHeightPct = Math.min(100, (stageSize.h / scaledH) * 100);
    const centerFracX = 0.5 - view.panX / scaledW;
    const centerFracY = 0.5 - view.panY / scaledH;
    vpLeftPct = Math.min(100 - vpWidthPct, Math.max(0, centerFracX * 100 - vpWidthPct / 2));
    vpTopPct = Math.min(100 - vpHeightPct, Math.max(0, centerFracY * 100 - vpHeightPct / 2));
  }

  const effectiveLoop = isSlideshow ? false : isLooping;

  const chromeHoverHandlers = {
    onMouseEnter: () => {
      isHoveringChromeRef.current = true;
      setChromeHidden(false);
      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    },
    onMouseLeave: () => {
      isHoveringChromeRef.current = false;
      resetChromeIdleTimer();
    },
  };

  return (
    <dialog
      ref={dialogRef}
      className={`lightbox${isExpanded ? ' is-maximized' : ''}${chromeHidden ? ' is-chrome-hidden' : ''}${showInspector ? ' has-inspector' : ''}`}
      aria-label={`${isVideo ? 'Video' : 'Image'} viewer: ${image.name}`}
      onMouseMove={resetChromeIdleTimer}
      onCancel={(e) => {
        e.preventDefault();
        if (getFullscreenElement()) {
          return;
        }
        if (showInspector) {
          setShowInspector(false);
          return;
        }
        if (isMaximized) {
          setIsMaximized(false);
          return;
        }
        onClose();
      }}
    >
      {/* Slideshow progress bar */}
      {isSlideshow && !isVideo && images.length > 1 && (
        <div
          key={`${image.id}-${currentIndex}`}
          className="slideshow-progress"
          style={{ animationDuration: `${SLIDESHOW_INTERVAL_MS}ms` }}
          aria-hidden="true"
        />
      )}

      {/* Top Bar */}
      <div className="lightbox-topbar" {...chromeHoverHandlers}>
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
                  {!isVideo && mpLabel ? ` (${mpLabel})` : ''}
                </span>
              </>
            )}
            {isVideo && durationLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>{durationLabel}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span>{formatBytes(image.size)}</span>
            <span aria-hidden="true">·</span>
            <span>
              {isVideo
                ? `${image.format} · Video`
                : isGif && image.animated
                  ? 'GIF · Animated'
                  : image.format}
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
          <button
            type="button"
            className={`lb-btn${isFavorite ? ' is-fav' : ''}`}
            onClick={() => {
              onToggleFavorite(image.id);
              showToast(isFavorite ? 'Removed from favorites' : 'Added to favorites');
            }}
            title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            aria-pressed={isFavorite}
          >
            <Star size={16} fill={isFavorite ? 'currentColor' : 'none'} />
          </button>

          {images.length > 1 && (
            <button
              type="button"
              className={`lb-btn hide-mobile${isSlideshow ? ' is-active' : ''}`}
              onClick={() => {
                setIsSlideshow((v) => {
                  const next = !v;
                  showToast(next ? 'Slideshow started' : 'Slideshow paused');
                  return next;
                });
              }}
              title={isSlideshow ? 'Pause slideshow (S)' : 'Start slideshow (S)'}
              aria-label={isSlideshow ? 'Pause slideshow' : 'Start slideshow'}
              aria-pressed={isSlideshow}
            >
              {isSlideshow ? <Pause size={16} /> : <Play size={16} />}
            </button>
          )}

          <button
            type="button"
            className="lb-btn hide-mobile"
            onClick={() => void copyShareLink()}
            title="Copy direct link to this item"
            aria-label="Copy direct link"
          >
            <Link2 size={16} />
          </button>

          <button
            type="button"
            className={`lb-btn${showInspector ? ' is-active' : ''}${hasCustomAdjustments || hasTransforms ? ' has-dot' : ''}`}
            onClick={() => setShowInspector((v) => !v)}
            title="Inspector & adjustments (I)"
            aria-label="Toggle inspector panel"
            aria-pressed={showInspector}
          >
            <Info size={16} />
          </button>

          <button
            type="button"
            className="lb-btn hide-mobile"
            onClick={onOpenShortcuts}
            title="Keyboard shortcuts (?)"
            aria-label="Open keyboard shortcuts"
          >
            <Keyboard size={16} />
          </button>

          <a
            href={url}
            download={image.name}
            className="lb-btn"
            title="Download original file (lossless)"
            aria-label="Download original file"
          >
            <Download size={16} />
          </a>

          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="lb-btn hide-mobile"
            title="Open original file in new tab"
            aria-label="Open original file in new tab"
          >
            <ExternalLink size={16} />
          </a>

          <button
            type="button"
            className={`lb-btn${isExpanded ? ' is-active' : ''}`}
            onClick={() => void toggleMaximize()}
            title={
              isExpanded
                ? 'Exit maximize (F)'
                : `Maximize ${isVideo ? 'video' : 'image'} (F)`
            }
            aria-label={isExpanded ? 'Exit fullscreen' : 'Enter fullscreen'}
            aria-pressed={isExpanded}
          >
            {isExpanded ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>

          <button
            type="button"
            className="lb-btn lb-btn-close"
            onClick={onClose}
            title="Close (Esc)"
            aria-label={`Close ${isVideo ? 'video' : 'image'} viewer`}
          >
            <X size={19} />
          </button>
        </div>
      </div>

      {/* Main Content Area: Stage + Optional Inspector Drawer */}
      <div className="lightbox-body">
        <div
          ref={stageRef}
          className={`lightbox-stage${canPan ? ' can-pan' : ''}${isDragging ? ' is-dragging' : ''}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={(e) => {
            if (
              e.target === imageRef.current ||
              e.target === videoRef.current ||
              e.target === stageRef.current
            ) {
              toggleDoubleClickZoom(e.clientX, e.clientY);
            }
          }}
        >
          {!isLoaded && !isError && (
            <div
              className="lightbox-spinner"
              aria-label={`Loading original ${isVideo ? 'video' : 'image'}`}
            />
          )}

          {isError ? (
            <div className="lightbox-error">
              <p>
                Could not {isVideo ? 'play this video format in your browser' : 'load original image'}.
              </p>
              <a href={url} target="_blank" rel="noopener noreferrer" className="btn-secondary">
                Try opening directly
              </a>
            </div>
          ) : isVideo ? (
            <video
              key={image.id}
              ref={videoRef}
              src={url}
              playsInline
              preload="auto"
              loop={effectiveLoop}
              muted={isMuted}
              draggable={false}
              aria-label={stripExtension(image.name)}
              className={`lightbox-image lightbox-video${isLoaded ? ' is-loaded' : ''}${showChecker ? ' has-checker' : ''}${pixelated ? ' is-pixelated' : ''}`}
              style={{
                width: baseWidth ? `${baseWidth}px` : undefined,
                height: baseHeight ? `${baseHeight}px` : undefined,
                transform: mediaTransform,
                filter: filterCss,
              }}
              onLoadedMetadata={(e) => {
                const el = e.currentTarget;
                const fallback = activeImageRef.current;
                const w = el.videoWidth || fallback.width || 1280;
                const h = el.videoHeight || fallback.height || 720;
                const dur =
                  Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
                if (dur !== null) {
                  setDuration(dur);
                }
                if (onMediaMetadata && (el.videoWidth > 0 || dur !== null)) {
                  onMediaMetadata(fallback.id, el.videoWidth, el.videoHeight, dur);
                }
                if (!hasInitializedViewRef.current) {
                  const nextFit = computeFitScale(w, h, false);
                  setNaturalSize({ w, h });
                  setFitScale(nextFit);
                  setView({ scale: nextFit, panX: 0, panY: 0 });
                  hasInitializedViewRef.current = true;
                }
                el.playbackRate = playbackRateRef.current;
                el.volume = volumeRef.current;
                setIsError(false);
                setIsLoaded(true);
              }}
              onLoadedData={() => {
                setIsError(false);
                setIsLoaded(true);
              }}
              onDurationChange={(e) => {
                const dur = e.currentTarget.duration;
                if (Number.isFinite(dur) && dur > 0) {
                  setDuration(dur);
                }
              }}
              onTimeUpdate={(e) => {
                setCurrentTime(e.currentTarget.currentTime);
              }}
              onPlay={() => setIsPlaying(true)}
              onPause={() => setIsPlaying(false)}
              onEnded={() => {
                setIsPlaying(false);
                if (isSlideshow && images.length > 1) {
                  onNavigate((currentIndex + 1) % images.length);
                }
              }}
              onError={() => {
                setIsError(true);
                setIsLoaded(false);
                setIsPlaying(false);
              }}
            />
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
                transform: mediaTransform,
                filter: filterCss,
              }}
              onLoad={(e) => {
                const el = e.currentTarget;
                const fallback = activeImageRef.current;
                const w = el.naturalWidth || fallback.width || 1000;
                const h = el.naturalHeight || fallback.height || 1000;
                if (!hasInitializedViewRef.current) {
                  const nextFit = computeFitScale(w, h, false);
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
              {...chromeHoverHandlers}
              onClick={(e) => {
                e.stopPropagation();
                onNavigate(currentIndex - 1);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Previous item"
              title="Previous item (←)"
            >
              <ChevronLeft size={26} />
            </button>
          )}

          {hasNext && (
            <button
              type="button"
              className="lb-nav lb-nav-next"
              {...chromeHoverHandlers}
              onClick={(e) => {
                e.stopPropagation();
                onNavigate(currentIndex + 1);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              aria-label="Next item"
              title="Next item (→)"
            >
              <ChevronRight size={26} />
            </button>
          )}

          {/* Interactive Zoom Minimap */}
          {showMinimap && (
            <div
              ref={minimapRef}
              className="zoom-minimap hide-mobile"
              style={{ width: minimapW, height: minimapH }}
              aria-label="Zoom navigator minimap"
              onPointerDown={(e) => {
                e.stopPropagation();
                minimapDraggingRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                panFromMinimap(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (!minimapDraggingRef.current) return;
                e.stopPropagation();
                panFromMinimap(e.clientX, e.clientY);
              }}
              onPointerUp={(e) => {
                if (!minimapDraggingRef.current) return;
                e.stopPropagation();
                minimapDraggingRef.current = false;
                try {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                } catch {
                  // Ignore
                }
              }}
              onDoubleClick={(e) => e.stopPropagation()}
            >
              {isVideo ? (
                <div className="minimap-video-bg">
                  <Film size={16} aria-hidden="true" />
                </div>
              ) : (
                <img
                  src={url}
                  alt=""
                  draggable={false}
                  className="minimap-img"
                  style={{
                    transform: `rotate(${rotation}deg) scaleX(${flipX ? -1 : 1})`,
                  }}
                />
              )}
              <div
                className="minimap-viewport"
                style={{
                  left: `${vpLeftPct}%`,
                  top: `${vpTopPct}%`,
                  width: `${vpWidthPct}%`,
                  height: `${vpHeightPct}%`,
                }}
              />
            </div>
          )}

          <Toast message={toastMsg} placement="lightbox" />
        </div>

        {/* Collapsible Inspector Drawer */}
        {showInspector && (
          <aside
            className="lightbox-inspector"
            aria-label="Media details and adjustments"
            {...chromeHoverHandlers}
          >
            <div className="inspector-header">
              <span>Inspector</span>
              <button
                type="button"
                className="inspector-close"
                onClick={() => setShowInspector(false)}
                aria-label="Close inspector"
              >
                <X size={15} />
              </button>
            </div>

            <div className="inspector-section">
              <h3>File Info</h3>
              <dl className="inspector-dl">
                <div>
                  <dt>Name</dt>
                  <dd className="inspector-wrap">{image.name}</dd>
                </div>
                <div>
                  <dt>Path</dt>
                  <dd className="inspector-wrap inspector-mono">{image.relativePath}</dd>
                </div>
                <div>
                  <dt>Format</dt>
                  <dd>
                    {image.format}
                    {isVideo ? ' (Video)' : isGif && image.animated ? ' (Animated)' : ''}
                  </dd>
                </div>
                {naturalSize && (
                  <div>
                    <dt>Resolution</dt>
                    <dd className="tabular">
                      {naturalSize.w} × {naturalSize.h} px
                    </dd>
                  </div>
                )}
                {aspectRatioLabel && (
                  <div>
                    <dt>Aspect Ratio</dt>
                    <dd className="tabular">{aspectRatioLabel}</dd>
                  </div>
                )}
                {!isVideo && mpLabel && (
                  <div>
                    <dt>Megapixels</dt>
                    <dd className="tabular">{mpLabel}</dd>
                  </div>
                )}
                {isVideo && durationLabel && (
                  <div>
                    <dt>Duration</dt>
                    <dd className="tabular">{durationLabel}</dd>
                  </div>
                )}
                <div>
                  <dt>File Size</dt>
                  <dd className="tabular">
                    {formatBytes(image.size)}
                    <span className="inspector-sub-val">
                      ({image.size.toLocaleString()} B)
                    </span>
                  </dd>
                </div>
                {image.modifiedAt && (
                  <div>
                    <dt>Modified</dt>
                    <dd>{formatDateTime(image.modifiedAt)}</dd>
                  </div>
                )}
                <div>
                  <dt>Zoom</dt>
                  <dd className="tabular">
                    {zoomPercent}% (Fit {Math.round(fitScale * 100)}%)
                  </dd>
                </div>
                {(rotation !== 0 || flipX) && (
                  <div>
                    <dt>Transform</dt>
                    <dd className="tabular">
                      {rotation}°{flipX ? ' · Flipped H' : ''}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="inspector-actions">
                <button type="button" className="inspector-btn" onClick={() => void copyFilename()}>
                  <Copy size={13} />
                  <span>Copy path</span>
                </button>
                <button type="button" className="inspector-btn" onClick={() => void copyShareLink()}>
                  <Link2 size={13} />
                  <span>Copy link</span>
                </button>
              </div>
            </div>

            <div className="inspector-section">
              <div className="inspector-section-head">
                <h3>
                  <SlidersHorizontal size={13} aria-hidden="true" />
                  <span>Adjustments</span>
                </h3>
                {(hasCustomAdjustments || hasTransforms) && (
                  <button
                    type="button"
                    className="inspector-reset"
                    onClick={() => {
                      setAdjustments(DEFAULT_ADJUSTMENTS);
                      setRotation(0);
                      setFlipX(false);
                    }}
                  >
                    Reset
                  </button>
                )}
              </div>

              <label className="adj-row">
                <span>
                  <span>Brightness</span>
                  <strong className="tabular">{adjustments.brightness}%</strong>
                </span>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={adjustments.brightness}
                  onChange={(e) =>
                    setAdjustments((a) => ({ ...a, brightness: Number(e.target.value) }))
                  }
                />
              </label>

              <label className="adj-row">
                <span>
                  <span>Contrast</span>
                  <strong className="tabular">{adjustments.contrast}%</strong>
                </span>
                <input
                  type="range"
                  min={50}
                  max={200}
                  value={adjustments.contrast}
                  onChange={(e) =>
                    setAdjustments((a) => ({ ...a, contrast: Number(e.target.value) }))
                  }
                />
              </label>

              <label className="adj-row">
                <span>
                  <span>Saturation</span>
                  <strong className="tabular">{adjustments.saturation}%</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={200}
                  value={adjustments.saturation}
                  onChange={(e) =>
                    setAdjustments((a) => ({ ...a, saturation: Number(e.target.value) }))
                  }
                />
              </label>

              <label className="adj-toggle">
                <input
                  type="checkbox"
                  checked={adjustments.invert}
                  onChange={(e) =>
                    setAdjustments((a) => ({ ...a, invert: e.target.checked }))
                  }
                />
                <span>Invert colors</span>
              </label>
              <p className="inspector-note">
                Preview-only — original file bytes are never modified.
              </p>
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <div className="lightbox-bottombar" {...chromeHoverHandlers}>
        {showFilmstrip && images.length > 1 && (
          <div className="lightbox-filmstrip" role="listbox" aria-label="Media filmstrip">
            {images.map((item, idx) => {
              const active = idx === currentIndex;
              const itemIsVideo = isVideoItem(item);
              const thumbUrl =
                item.srcUrl ??
                buildImageUrl(item.relativePath, `${item.size}-${item.modifiedAt}`);
              return (
                <button
                  key={item.id}
                  ref={active ? filmstripActiveRef : undefined}
                  type="button"
                  role="option"
                  aria-selected={active}
                  className={`filmstrip-item${active ? ' is-active' : ''}`}
                  onClick={() => onNavigate(idx)}
                  title={item.name}
                >
                  {itemIsVideo ? (
                    <>
                      <video
                        src={thumbUrl.includes('#') ? thumbUrl : `${thumbUrl}#t=0.001`}
                        muted
                        playsInline
                        preload="metadata"
                        className="filmstrip-media"
                      />
                      <span className="filmstrip-video-dot" aria-hidden="true">
                        <Play size={8} fill="currentColor" strokeWidth={0} />
                      </span>
                    </>
                  ) : (
                    <img
                      src={thumbUrl}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="filmstrip-media"
                    />
                  )}
                  {favorites.has(item.id) && (
                    <span className="filmstrip-fav-dot" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        )}

        {isVideo && !isError && (
          <div className="video-controls-bar" role="toolbar" aria-label="Video playback controls">
            <button
              type="button"
              className="lb-btn hide-mobile"
              onClick={() => stepFrame(-1)}
              title="Previous frame (,)"
              aria-label="Step back one frame"
            >
              <SkipBack size={14} />
            </button>

            <button
              type="button"
              className="lb-btn"
              onClick={togglePlayPause}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              aria-label={isPlaying ? 'Pause video' : 'Play video'}
            >
              {isPlaying ? (
                <Pause size={15} fill="currentColor" strokeWidth={0} />
              ) : (
                <Play size={15} fill="currentColor" strokeWidth={0} />
              )}
            </button>

            <button
              type="button"
              className="lb-btn hide-mobile"
              onClick={() => stepFrame(1)}
              title="Next frame (.)"
              aria-label="Step forward one frame"
            >
              <SkipForward size={14} />
            </button>

            <span className="video-time tabular" aria-label="Elapsed time">
              {currentTimeLabel}
            </span>

            <div
              className="video-seek-wrap"
              onMouseMove={(e) => {
                if (duration <= 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
                setSeekHover({ time: pct * duration, pct: pct * 100 });
              }}
              onMouseLeave={() => setSeekHover(null)}
            >
              {seekHover && (
                <span
                  className="seek-tooltip tabular"
                  style={{ left: `${seekHover.pct}%` }}
                  aria-hidden="true"
                >
                  {formatDuration(seekHover.time) ?? '0:00'}
                </span>
              )}
              <input
                type="range"
                className="video-seek"
                min={0}
                max={duration > 0 ? duration : 0}
                step={0.01}
                value={Math.min(currentTime, duration > 0 ? duration : 0)}
                disabled={duration <= 0}
                aria-label="Seek video"
                style={
                  {
                    '--progress': `${progressPercent}%`,
                  } as React.CSSProperties
                }
                onChange={(e) => {
                  const nextTime = Number(e.target.value);
                  setCurrentTime(nextTime);
                  if (videoRef.current) {
                    videoRef.current.currentTime = nextTime;
                  }
                }}
              />
            </div>

            <span className="video-time tabular" aria-label="Total duration">
              {durationLabel ?? '0:00'}
            </span>

            <button
              type="button"
              className="lb-btn"
              onClick={restartVideo}
              title="Restart video (R)"
              aria-label="Restart video"
            >
              <RotateCcw size={14} />
            </button>

            <div className="volume-group">
              <button
                type="button"
                className={`lb-btn${isMuted || volume === 0 ? ' is-active' : ''}`}
                onClick={toggleMute}
                title={isMuted ? 'Unmute (M)' : 'Mute (M)'}
                aria-label={isMuted ? 'Unmute video' : 'Mute video'}
                aria-pressed={isMuted}
              >
                {isMuted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
              </button>
              <input
                type="range"
                className="volume-slider hide-mobile"
                min={0}
                max={1}
                step={0.05}
                value={isMuted ? 0 : volume}
                aria-label="Volume"
                onChange={(e) => {
                  const next = Number(e.target.value);
                  setVolume(next);
                  const vid = videoRef.current;
                  if (vid) {
                    vid.volume = next;
                    if (next > 0 && vid.muted) {
                      vid.muted = false;
                      setIsMuted(false);
                    }
                  } else if (next > 0 && isMuted) {
                    setIsMuted(false);
                  }
                }}
              />
            </div>

            <button
              type="button"
              className={`lb-btn${isLooping ? ' is-active' : ''}`}
              onClick={() => setIsLooping((v) => !v)}
              title={isLooping ? 'Disable loop' : 'Enable loop'}
              aria-label="Toggle video loop"
              aria-pressed={isLooping}
            >
              <Repeat size={14} />
            </button>

            <button
              type="button"
              className="lb-pill video-speed-btn tabular"
              onClick={cyclePlaybackRate}
              title="Change playback speed"
              aria-label={`Playback speed ${playbackRate}x`}
            >
              {playbackRate}×
            </button>

            <button
              type="button"
              className="lb-btn hide-mobile"
              onClick={captureVideoFrame}
              title="Save current frame as PNG"
              aria-label="Capture video frame"
            >
              <Camera size={14} />
            </button>

            {isPiPSupported() && (
              <button
                type="button"
                className={`lb-btn hide-mobile${isPiP ? ' is-active' : ''}`}
                onClick={() => void togglePiP()}
                title="Picture-in-Picture"
                aria-label="Toggle Picture-in-Picture"
                aria-pressed={isPiP}
              >
                <PictureInPicture2 size={14} />
              </button>
            )}
          </div>
        )}

        <div className="zoom-dock" role="toolbar" aria-label="Zoom and view controls">
          <button
            type="button"
            className="lb-btn"
            onClick={() => zoomToCenter(view.scale / ZOOM_STEP)}
            disabled={view.scale <= getScaleBounds(fitScale).min + 0.001}
            title="Zoom out (-)"
            aria-label="Zoom out"
          >
            <ZoomOut size={16} />
          </button>

          <button
            type="button"
            className="zoom-readout tabular"
            onClick={() => (isAtFit ? setActualSize() : resetToFit())}
            title="Click to toggle Fit / 100%"
            aria-live="polite"
          >
            {zoomPercent}%
          </button>

          <button
            type="button"
            className="lb-btn"
            onClick={() => zoomToCenter(view.scale * ZOOM_STEP)}
            disabled={view.scale >= getScaleBounds(fitScale).max - 0.001}
            title="Zoom in (+)"
            aria-label="Zoom in"
          >
            <ZoomIn size={16} />
          </button>

          <span className="dock-divider" aria-hidden="true" />

          <button
            type="button"
            className={`lb-pill${isAtFit ? ' is-active' : ''}`}
            onClick={resetToFit}
            title="Fit to screen (0)"
          >
            <Scan size={13} aria-hidden="true" />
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

          <button
            type="button"
            className={`lb-pill hide-mobile${Math.abs(view.scale - 2) < 0.02 ? ' is-active' : ''}`}
            onClick={() => zoomToCenter(2)}
            title="Zoom to 200%"
          >
            2×
          </button>

          <span className="dock-divider" aria-hidden="true" />

          <button
            type="button"
            className="lb-btn"
            onClick={() => rotateBy(-90)}
            title="Rotate 90° left ([)"
            aria-label="Rotate left"
          >
            <RotateCcw size={15} />
          </button>

          <button
            type="button"
            className="lb-btn"
            onClick={() => rotateBy(90)}
            title="Rotate 90° right (])"
            aria-label="Rotate right"
          >
            <RotateCw size={15} />
          </button>

          <button
            type="button"
            className={`lb-btn${flipX ? ' is-active' : ''}`}
            onClick={() => setFlipX((v) => !v)}
            title="Flip horizontally (H)"
            aria-label="Flip horizontally"
            aria-pressed={flipX}
          >
            <FlipHorizontal2 size={15} />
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
              <Play size={14} />
            </button>
          )}

          {(!isVideo || isWebm) && (
            <button
              type="button"
              className={`lb-btn${showChecker ? ' is-active' : ''}`}
              onClick={() => setShowChecker((v) => !v)}
              title="Toggle transparency checkerboard"
              aria-label="Toggle transparency checkerboard"
              aria-pressed={showChecker}
            >
              <Grid size={15} />
            </button>
          )}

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
            <Sparkles size={15} />
          </button>

          {images.length > 1 && (
            <button
              type="button"
              className={`lb-btn${showFilmstrip ? ' is-active' : ''}`}
              onClick={() => setShowFilmstrip((v) => !v)}
              title="Toggle thumbnail filmstrip (T)"
              aria-label="Toggle filmstrip"
              aria-pressed={showFilmstrip}
            >
              <Film size={15} />
            </button>
          )}
        </div>

        <p className="lightbox-hint hide-mobile">
          {isVideo
            ? 'Scroll/pinch zoom · Drag pan · Double-click 1:1 · Space play/pause · ,/. step frame · [ / ] rotate · I inspector · T strip · F maximize'
            : 'Scroll/pinch zoom · Drag pan · Double-click 1:1 · [ / ] rotate · H flip · I inspector · T filmstrip · S slideshow · F maximize'}
        </p>
      </div>
    </dialog>
  );
}
