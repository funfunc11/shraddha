export interface ImageItem {
  id: string;
  name: string;
  relativePath: string;
  folder: string;
  format: string;
  size: number;
  width: number | null;
  height: number | null;
  modifiedAt: string;
  srcUrl?: string;
  animated?: boolean;
}

export interface ImageManifest {
  generatedAt: string;
  totalCount: number;
  totalBytes: number;
  images: ImageItem[];
}

export type SortOption =
  | 'name-asc'
  | 'name-desc'
  | 'size-desc'
  | 'size-asc'
  | 'date-desc'
  | 'date-asc';

export type ThemeMode = 'dark' | 'light';
