import { Images, Keyboard, Moon, Star, Sun } from 'lucide-react';
import type { ThemeMode } from '../types';
import { formatBytes } from '../utils/format';

interface HeaderProps {
  imageCount: number;
  videoCount: number;
  totalBytes: number;
  favoriteCount: number;
  favoritesOnly: boolean;
  onToggleFavorites: () => void;
  onOpenShortcuts: () => void;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onResetFilters: () => void;
}

export function Header({
  imageCount,
  videoCount,
  totalBytes,
  favoriteCount,
  favoritesOnly,
  onToggleFavorites,
  onOpenShortcuts,
  theme,
  onToggleTheme,
  onResetFilters,
}: HeaderProps) {
  const totalCount = imageCount + videoCount;
  const parts: string[] = [];
  if (imageCount > 0) {
    parts.push(`${imageCount.toLocaleString()} ${imageCount === 1 ? 'image' : 'images'}`);
  }
  if (videoCount > 0) {
    parts.push(`${videoCount.toLocaleString()} ${videoCount === 1 ? 'video' : 'videos'}`);
  }
  const metaText =
    totalCount === 0
      ? 'Original quality viewer'
      : `${parts.join(' · ')} · ${formatBytes(totalBytes)} · Original quality`;

  return (
    <header className="site-header">
      <div className="container header-inner">
        <button
          type="button"
          className="brand"
          onClick={onResetFilters}
          aria-label="Reset gallery view to page 1"
        >
          <span className="brand-icon" aria-hidden="true">
            <Images size={20} strokeWidth={1.8} />
          </span>
          <span className="brand-text">
            <span className="brand-title">Media Gallery</span>
            <span className="brand-meta">{metaText}</span>
          </span>
        </button>

        <div className="header-actions">
          {(favoriteCount > 0 || favoritesOnly) && (
            <button
              type="button"
              className={`header-pill-btn${favoritesOnly ? ' is-active' : ''}`}
              onClick={onToggleFavorites}
              aria-pressed={favoritesOnly}
              aria-label={
                favoritesOnly
                  ? 'Show all items instead of favorites'
                  : `Filter to ${favoriteCount} favorite items`
              }
              title={favoritesOnly ? 'Show all items' : 'Show favorites'}
            >
              <Star
                size={15}
                fill={favoritesOnly ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <span className="tabular">{favoriteCount}</span>
            </button>
          )}

          <button
            type="button"
            className="icon-btn hide-mobile"
            onClick={onOpenShortcuts}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
          >
            <Keyboard size={18} />
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </div>
    </header>
  );
}
