export type MediaType = 'image' | 'video';

export type MediaTypeFilter = 'all' | 'image' | 'video';

export type ViewMode = 'compact' | 'comfortable' | 'large' | 'list';

export interface MediaAdjustments {
  brightness: number;
  contrast: number;
  saturation: number;
  invert: boolean;
}

export interface ImageItem {
  id: string;
  name: string;
  relativePath: string;
  folder: string;
  format: string;
  mediaType?: MediaType;
  size: number;
  width: number | null;
  height: number | null;
  duration?: number | null;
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
  | 'date-asc'
  | 'resolution-desc';

export type ThemeMode = 'dark' | 'light';
