import { ChevronLeft, ChevronRight } from 'lucide-react';
import { getPageTokens } from '../utils/format';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}

export function Pagination({
  currentPage,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}: PaginationProps) {
  if (totalItems === 0) return null;

  const start = (currentPage - 1) * pageSize + 1;
  const end = Math.min(currentPage * pageSize, totalItems);
  const tokens = getPageTokens(currentPage, totalPages);

  return (
    <nav className="pagination" aria-label="Pagination">
      <p className="pagination-summary tabular">
        Showing <strong>{start}</strong>–<strong>{end}</strong> of{' '}
        <strong>{totalItems}</strong>
      </p>

      {totalPages > 1 && (
        <div className="pagination-controls">
          <button
            type="button"
            className="page-btn page-nav"
            onClick={() => onPageChange(currentPage - 1)}
            disabled={currentPage <= 1}
            aria-label="Go to previous page"
          >
            <ChevronLeft size={16} />
            <span className="page-nav-label">Prev</span>
          </button>

          <ul className="page-list">
            {tokens.map((token) =>
              typeof token === 'number' ? (
                <li key={token}>
                  <button
                    type="button"
                    className={`page-btn${token === currentPage ? ' is-active' : ''}`}
                    aria-current={token === currentPage ? 'page' : undefined}
                    aria-label={`Page ${token}`}
                    onClick={() => onPageChange(token)}
                  >
                    {token}
                  </button>
                </li>
              ) : (
                <li key={token} className="page-ellipsis" aria-hidden="true">
                  …
                </li>
              ),
            )}
          </ul>

          <button
            type="button"
            className="page-btn page-nav"
            onClick={() => onPageChange(currentPage + 1)}
            disabled={currentPage >= totalPages}
            aria-label="Go to next page"
          >
            <span className="page-nav-label">Next</span>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </nav>
  );
}
