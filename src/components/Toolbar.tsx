import type { RefObject } from 'react';
import {
  Film,
  Grid2X2,
  Grid3X3,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { MediaTypeFilter, SortOption, ViewMode } from '../types';
import { isVideoFormat } from '../utils/format';
import { PAGE_SIZE_OPTIONS } from '../utils/urlState';

interface ToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
  searchInputRef?: RefObject<HTMLInputElement>;
  sort: SortOption;
  onSortChange: (value: SortOption) => void;
  pageSize: number;
  onPageSizeChange: (value: number) => void;
  folders: string[];
  folder: string;
  onFolderChange: (value: string) => void;
  formats: string[];
  formatCounts: Record<string, number>;
  format: string;
  onFormatChange: (value: string) => void;
  mediaType: MediaTypeFilter;
  onMediaTypeChange: (value: MediaTypeFilter) => void;
  imageCount: number;
  videoCount: number;
  favoritesOnly: boolean;
  favoriteCount: number;
  onToggleFavoritesOnly: () => void;
  viewMode: ViewMode;
  onViewModeChange: (value: ViewMode) => void;
  onClearFilters: () => void;
  filteredCount: number;
  totalCount: number;
}

const VIEW_MODES: { value: ViewMode; label: string; icon: typeof Grid3X3 }[] = [
  { value: 'compact', label: 'Compact grid', icon: Grid3X3 },
  { value: 'comfortable', label: 'Standard grid', icon: LayoutGrid },
  { value: 'large', label: 'Large grid', icon: Grid2X2 },
  { value: 'list', label: 'List view', icon: List },
];

export function Toolbar({
  query,
  onQueryChange,
  searchInputRef,
  sort,
  onSortChange,
  pageSize,
  onPageSizeChange,
  folders,
  folder,
  onFolderChange,
  formats,
  formatCounts,
  format,
  onFormatChange,
  mediaType,
  onMediaTypeChange,
  imageCount,
  videoCount,
  favoritesOnly,
  favoriteCount,
  onToggleFavoritesOnly,
  viewMode,
  onViewModeChange,
  onClearFilters,
  filteredCount,
  totalCount,
}: ToolbarProps) {
  const isFiltered =
    query.trim().length > 0 ||
    folder !== '' ||
    format !== '' ||
    mediaType !== 'all' ||
    favoritesOnly;

  const showMediaToggle = imageCount > 0 && videoCount > 0;

  return (
    <section className="toolbar" aria-label="Gallery controls">
      <div className="search-field">
        <Search size={16} className="search-icon" aria-hidden="true" />
        <input
          ref={searchInputRef}
          type="search"
          className="search-input"
          placeholder="Search filenames…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          aria-label="Search images and videos by filename"
          onKeyDown={(e) => {
            if (e.key === 'Escape' && query) {
              e.stopPropagation();
              onQueryChange('');
            }
          }}
        />
        {query ? (
          <button
            type="button"
            className="search-clear"
            onClick={() => onQueryChange('')}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        ) : (
          <kbd className="search-kbd hide-mobile" aria-hidden="true">
            /
          </kbd>
        )}
      </div>

      <div className="toolbar-controls">
        {showMediaToggle && (
          <div className="segmented-control" role="group" aria-label="Filter by media type">
            <button
              type="button"
              className={`seg-btn${mediaType === 'all' ? ' is-active' : ''}`}
              aria-pressed={mediaType === 'all'}
              onClick={() => onMediaTypeChange('all')}
            >
              All
            </button>
            <button
              type="button"
              className={`seg-btn${mediaType === 'image' ? ' is-active' : ''}`}
              aria-pressed={mediaType === 'image'}
              onClick={() => onMediaTypeChange('image')}
              title={`Show images (${imageCount})`}
            >
              <ImageIcon size={14} aria-hidden="true" />
              <span>Images</span>
            </button>
            <button
              type="button"
              className={`seg-btn${mediaType === 'video' ? ' is-active' : ''}`}
              aria-pressed={mediaType === 'video'}
              onClick={() => onMediaTypeChange('video')}
              title={`Show videos (${videoCount})`}
            >
              <Film size={14} aria-hidden="true" />
              <span>Videos</span>
            </button>
          </div>
        )}

        {folders.length > 0 && (
          <label className="select-group">
            <span className="select-label">Folder</span>
            <select
              className="select-control"
              value={folder}
              onChange={(e) => onFolderChange(e.target.value)}
              aria-label="Filter by folder"
            >
              <option value="">All folders</option>
              <option value="__root__">Root (images/)</option>
              {folders.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="select-group">
          <span className="select-label">Sort</span>
          <select
            className="select-control"
            value={sort}
            onChange={(e) => onSortChange(e.target.value as SortOption)}
            aria-label="Sort media"
          >
            <option value="name-asc">Name (A–Z)</option>
            <option value="name-desc">Name (Z–A)</option>
            <option value="size-desc">Largest first</option>
            <option value="size-asc">Smallest first</option>
            <option value="resolution-desc">Highest resolution</option>
            <option value="date-desc">Newest first</option>
            <option value="date-asc">Oldest first</option>
          </select>
        </label>

        <label className="select-group">
          <span className="select-label">Per page</span>
          <select
            className="select-control"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            aria-label="Items per page"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>

        <div className="segmented-control view-switcher" role="group" aria-label="Layout view">
          {VIEW_MODES.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              className={`seg-btn seg-btn-icon${viewMode === value ? ' is-active' : ''}`}
              aria-pressed={viewMode === value}
              aria-label={label}
              title={label}
              onClick={() => onViewModeChange(value)}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      </div>

      {(formats.length > 1 || favoriteCount > 0 || favoritesOnly) && (
        <div className="format-pills" role="group" aria-label="Filter by format">
          <button
            type="button"
            className={`format-pill${format === '' && !favoritesOnly ? ' is-active' : ''}`}
            aria-pressed={format === '' && !favoritesOnly}
            onClick={() => {
              onFormatChange('');
              if (favoritesOnly) onToggleFavoritesOnly();
            }}
          >
            <span>All</span>
            <span className="format-pill-count tabular">{totalCount}</span>
          </button>

          {(favoriteCount > 0 || favoritesOnly) && (
            <button
              type="button"
              className={`format-pill format-pill-fav${favoritesOnly ? ' is-active' : ''}`}
              aria-pressed={favoritesOnly}
              onClick={onToggleFavoritesOnly}
            >
              <Star
                size={12}
                fill={favoritesOnly ? 'currentColor' : 'none'}
                aria-hidden="true"
              />
              <span>Favorites</span>
              <span className="format-pill-count tabular">{favoriteCount}</span>
            </button>
          )}

          {formats.map((fmt) => {
            const active = format === fmt;
            const isGif = fmt === 'GIF';
            const isVideo = isVideoFormat(fmt);
            return (
              <button
                key={fmt}
                type="button"
                className={`format-pill${active ? ' is-active' : ''}${isGif ? ' format-pill-gif' : ''}${isVideo ? ' format-pill-video' : ''}`}
                aria-pressed={active}
                onClick={() => onFormatChange(active ? '' : fmt)}
              >
                <span>{fmt}</span>
                <span className="format-pill-count tabular">
                  {formatCounts[fmt] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {isFiltered && (
        <div className="filter-status" aria-live="polite">
          <span>
            Showing <strong>{filteredCount}</strong> of {totalCount} items
          </span>
          <button
            type="button"
            className="filter-clear-btn"
            onClick={onClearFilters}
          >
            <X size={12} aria-hidden="true" />
            <span>Clear filters</span>
          </button>
        </div>
      )}
    </section>
  );
}
