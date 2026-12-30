import { useState } from 'react';
import { Maximize2 } from 'lucide-react';
import type { ImageItem } from '../types';
import {
  buildImageUrl,
  formatBytes,
  formatResolution,
  stripExtension,
} from '../utils/format';

interface ImageGridProps {
  images: ImageItem[];
  onOpenImage: (image: ImageItem) => void;
  onImageLoadedDimensions?: (id: string, width: number, height: number) => void;
}

interface ImageCardProps {
  image: ImageItem;
  priority: boolean;
  onOpen: (image: ImageItem) => void;
  onDimensions?: (id: string, width: number, height: number) => void;
}

function ImageCard({ image, priority, onOpen, onDimensions }: ImageCardProps) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const url =
    image.srcUrl ??
    buildImageUrl(image.relativePath, `${image.size}-${image.modifiedAt}`);
  const resolution = formatResolution(image.width, image.height);
  const isGif = image.format.toUpperCase() === 'GIF';

  return (
    <article className="image-card">
      <button
        type="button"
        className="image-card-trigger"
        onClick={() => onOpen(image)}
        aria-label={`Maximize ${image.name} (${resolution}, ${formatBytes(image.size)}${isGif && image.animated ? ', animated GIF' : ''})`}
      >
        <div className="image-frame">
          {!loaded && !failed && (
            <div className="image-skeleton" aria-hidden="true" />
          )}

          {failed ? (
            <div className="image-error" role="img" aria-label={`Failed to load ${image.name}`}>
              <span>Unable to load image</span>
            </div>
          ) : (
            <img
              src={url}
              alt={stripExtension(image.name)}
              width={image.width ?? undefined}
              height={image.height ?? undefined}
              loading={priority ? 'eager' : 'lazy'}
              decoding="async"
              fetchPriority={priority ? 'high' : 'auto'}
              className={`image-thumb${loaded ? ' is-loaded' : ''}`}
              onLoad={(e) => {
                setLoaded(true);
                const el = e.currentTarget;
                if (
                  onDimensions &&
                  el.naturalWidth > 0 &&
                  el.naturalHeight > 0 &&
                  (image.width !== el.naturalWidth ||
                    image.height !== el.naturalHeight)
                ) {
                  onDimensions(image.id, el.naturalWidth, el.naturalHeight);
                }
              }}
              onError={() => setFailed(true)}
            />
          )}

          {isGif && (
            <span
              className="gif-corner-badge"
              aria-hidden="true"
              title={image.animated ? 'Animated GIF' : 'GIF image'}
            >
              {image.animated ? 'GIF · ANIM' : 'GIF'}
            </span>
          )}

          <div className="image-hover-overlay" aria-hidden="true">
            <span className="expand-pill">
              <Maximize2 size={14} />
              <span>View original</span>
            </span>
          </div>
        </div>

        <div className="image-card-meta">
          <div className="image-card-title-row">
            <span className="image-name" title={image.relativePath}>
              {image.name}
            </span>
            <span className={`format-badge${isGif ? ' format-badge-gif' : ''}`}>
              {image.format}
            </span>
          </div>
          <div className="image-card-sub">
            <span className="tabular">{resolution}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">{formatBytes(image.size)}</span>
            {isGif && image.animated && (
              <>
                <span aria-hidden="true">·</span>
                <span>Animated</span>
              </>
            )}
          </div>
        </div>
      </button>
    </article>
  );
}

export function ImageGrid({
  images,
  onOpenImage,
  onImageLoadedDimensions,
}: ImageGridProps) {
  return (
    <section className="image-grid" aria-label="Image listing">
      {images.map((image, index) => (
        <ImageCard
          key={image.id}
          image={image}
          priority={index < 4}
          onOpen={onOpenImage}
          onDimensions={onImageLoadedDimensions}
        />
      ))}
    </section>
  );
}
