import { FolderOpen, SearchX } from 'lucide-react';

interface EmptyStateProps {
  mode: 'empty-folder' | 'no-matches';
  onClearFilters?: () => void;
}

export function EmptyState({ mode, onClearFilters }: EmptyStateProps) {
  if (mode === 'no-matches') {
    return (
      <div className="empty-state" role="status">
        <span className="empty-icon" aria-hidden="true">
          <SearchX size={28} strokeWidth={1.6} />
        </span>
        <h2>No matching images</h2>
        <p>Try a different filename search or clear the active filters.</p>
        {onClearFilters && (
          <button type="button" className="btn-secondary" onClick={onClearFilters}>
            Clear filters
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="empty-state" role="status">
      <span className="empty-icon" aria-hidden="true">
        <FolderOpen size={28} strokeWidth={1.6} />
      </span>
      <h2>No images found</h2>
      <p>
        Add your image files (PNG, JPG, WebP, AVIF, GIF, SVG, BMP, TIFF) to the{' '}
        <code>images/</code> folder at the project root and rebuild or refresh.
      </p>
    </div>
  );
}
