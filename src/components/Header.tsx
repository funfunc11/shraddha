import { Images, Moon, Sun } from 'lucide-react';
import type { ThemeMode } from '../types';
import { formatBytes } from '../utils/format';

interface HeaderProps {
  totalCount: number;
  totalBytes: number;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onResetFilters: () => void;
}

export function Header({
  totalCount,
  totalBytes,
  theme,
  onToggleTheme,
  onResetFilters,
}: HeaderProps) {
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
            <span className="brand-title">Image Gallery</span>
            <span className="brand-meta">
              {totalCount === 0
                ? 'Original quality viewer'
                : `${totalCount.toLocaleString()} ${totalCount === 1 ? 'image' : 'images'} · ${formatBytes(totalBytes)} · Original quality`}
            </span>
          </span>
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
    </header>
  );
}
