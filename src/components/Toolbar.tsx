import { Search, X } from 'lucide-react';
import type { SortOption } from '../types';
import { PAGE_SIZE_OPTIONS } from '../utils/urlState';

interface ToolbarProps {
  query: string;
  onQueryChange: (value: string) => void;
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
  filteredCount: number;
  totalCount: number;
}

export function Toolbar({
  query,
  onQueryChange,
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
  filteredCount,
  totalCount,
}: ToolbarProps) {
  const isFiltered = query.trim().length > 0 || folder !== '' || format !== '';

  return (
    <section className="toolbar" aria-label="Gallery controls">
      <div className="search-field">
        <Search size={16} className="search-icon" aria-hidden="true" />
        <input
          type="search"
          className="search-input"
          placeholder="Search filenames…"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          aria-label="Search images by filename"
        />
        {query && (
          <button
            type="button"
            className="search-clear"
            onClick={() => onQueryChange('')}
            aria-label="Clear search"
          >
            <X size={14} />
          </button>
        )}
      </div>

      <div className="toolbar-controls">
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
            aria-label="Sort images"
          >
            <option value="name-asc">Name (A–Z)</option>
            <option value="name-desc">Name (Z–A)</option>
            <option value="size-desc">Largest first</option>
            <option value="size-asc">Smallest first</option>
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
            aria-label="Images per page"
          >
            {PAGE_SIZE_OPTIONS.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      {formats.length > 1 && (
        <div className="format-pills" role="group" aria-label="Filter by format">
          <button
            type="button"
            className={`format-pill${format === '' ? ' is-active' : ''}`}
            aria-pressed={format === ''}
            onClick={() => onFormatChange('')}
          >
            <span>All</span>
            <span className="format-pill-count tabular">{totalCount}</span>
          </button>
          {formats.map((fmt) => {
            const active = format === fmt;
            const isGif = fmt === 'GIF';
            return (
              <button
                key={fmt}
                type="button"
                className={`format-pill${active ? ' is-active' : ''}${isGif ? ' format-pill-gif' : ''}`}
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
          Showing {filteredCount} of {totalCount} images
        </div>
      )}
    </section>
  );
}
