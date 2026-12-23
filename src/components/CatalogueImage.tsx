import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { ImageOff } from 'lucide-react';
import { LOCAL_MEDIA_PREFIX, resolveLocalMedia } from '@/catalogue/media';
import { webpSibling } from '@/catalogue/images';

interface Props {
  src: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  lazy?: boolean;
  priority?: boolean;
  /**
   * Never draw the image larger than this multiple of its real size. Catalogue
   * crops are small; stretching them 5× just shows blur. Leave unset to fill.
   */
  maxUpscale?: number;
  /** Rendered instead when the file is missing or fails to load. */
  fallback?: ReactNode;
}

/** Turns a catalogue image URL (incl. browser-stored `local-media:` uploads) into a src. */
export function useImageSrc(url: string): { src: string | null; missing: boolean } {
  const isLocal = url.startsWith(LOCAL_MEDIA_PREFIX);
  const [state, setState] = useState<{ url: string; src: string | null }>(() => ({ url, src: isLocal ? null : url }));

  useEffect(() => {
    if (!isLocal) {
      setState({ url, src: url });
      return;
    }
    let live = true;
    setState({ url, src: null });
    void resolveLocalMedia(url).then((src) => {
      if (live) setState({ url, src: src ?? '' });
    });
    return () => {
      live = false;
    };
  }, [url, isLocal]);

  const current = state.url === url ? state.src : isLocal ? null : url;
  return { src: current || null, missing: current === '' };
}

export function CatalogueImage({ src: url, alt, className = '', style, lazy = true, priority, maxUpscale, fallback }: Props) {
  const { src, missing } = useImageSrc(url);
  const [failed, setFailed] = useState(false);
  // Set when the WebP copy is missing, to retry with the original file.
  const [noWebp, setNoWebp] = useState(false);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    setFailed(false);
    setNoWebp(false);
    setNatural(null);
  }, [url]);

  if (missing || failed) {
    return (
      <>
        {fallback ?? (
          <div role="img" aria-label={alt} className={`flex items-center justify-center bg-navy-50 text-navy-300 ${className}`}>
            <ImageOff className="h-6 w-6" aria-hidden />
          </div>
        )}
      </>
    );
  }
  if (!src) return <div aria-hidden className={`animate-pulse bg-navy-50 ${className}`} />;

  const cap =
    maxUpscale && natural ? { maxWidth: natural.w * maxUpscale, maxHeight: natural.h * maxUpscale } : undefined;

  const webp = noWebp ? null : webpSibling(src);
  const img = (
    <img
      src={src}
      alt={alt}
      loading={lazy && !priority ? 'lazy' : undefined}
      fetchPriority={priority ? 'high' : undefined}
      decoding="async"
      className={className}
      style={{ ...style, ...cap }}
      onLoad={(e) => maxUpscale && setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
      onError={() => (webp ? setNoWebp(true) : setFailed(true))}
    />
  );
  if (!webp) return img;
  // display: contents keeps the <img> as the layout box, exactly as without <picture>.
  return (
    <picture key={src} className="contents">
      <source srcSet={webp} type="image/webp" />
      {img}
    </picture>
  );
}
