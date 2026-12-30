import type { SortOption } from '../types';

export const PAGE_SIZE_OPTIONS = [12, 24, 48, 96] as const;
export const DEFAULT_PAGE_SIZE = 12;
export const DEFAULT_SORT: SortOption = 'name-asc';

const VALID_SORTS = new Set<SortOption>([
  'name-asc',
  'name-desc',
  'size-desc',
  'size-asc',
  'date-desc',
  'date-asc',
]);

export interface GalleryUrlState {
  page: number;
  pageSize: number;
  query: string;
  sort: SortOption;
  folder: string;
  format: string;
}

export function readUrlState(): GalleryUrlState {
  const params = new URLSearchParams(window.location.search);

  const rawPage = Number(params.get('page'));
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;

  const rawSize = Number(params.get('size'));
  const pageSize = (PAGE_SIZE_OPTIONS as readonly number[]).includes(rawSize)
    ? rawSize
    : DEFAULT_PAGE_SIZE;

  const rawSort = params.get('sort') as SortOption | null;
  const sort = rawSort && VALID_SORTS.has(rawSort) ? rawSort : DEFAULT_SORT;

  const query = params.get('q') ?? '';
  const folder = params.get('folder') ?? '';
  const format = (params.get('format') ?? '').toUpperCase();

  return { page, pageSize, query, sort, folder, format };
}

export function writeUrlState(state: GalleryUrlState, replace = false): void {
  const params = new URLSearchParams();
  if (state.page > 1) params.set('page', String(state.page));
  if (state.pageSize !== DEFAULT_PAGE_SIZE) {
    params.set('size', String(state.pageSize));
  }
  if (state.sort !== DEFAULT_SORT) params.set('sort', state.sort);
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.folder) params.set('folder', state.folder);
  if (state.format) params.set('format', state.format);

  const search = params.toString();
  const nextUrl = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;

  if (nextUrl === `${window.location.pathname}${window.location.search}${window.location.hash}`) {
    return;
  }

  if (replace) {
    window.history.replaceState(null, '', nextUrl);
  } else {
    window.history.pushState(null, '', nextUrl);
  }
}
