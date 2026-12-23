import { Camera } from 'lucide-react';
import type { Product, ProductImage } from '@/catalogue/types';
import { productCoverImage } from '@/catalogue/images';
import { CatalogueImage } from './CatalogueImage';
import { BrandMark } from '@/components/BrandMark';

interface Props {
  product: Product;
  /** Specific image to show; defaults to the product's primary image. */
  image?: ProductImage;
  className?: string;
  imgClassName?: string;
  lazy?: boolean;
  /** Upscale limit for small catalogue crops (see CatalogueImage). */
  maxUpscale?: number;
}

/**
 * Product image, or a branded placeholder when no photo has been added yet.
 * Images are shown whole (contain) — catalogue photos come in every shape and
 * cropping them could hide the product or its printed model label.
 */
export function ProductPhoto({ product, image, className = '', imgClassName = '', lazy = true, maxUpscale = 2.5 }: Props) {
  const img = image ?? productCoverImage(product);
  if (img) {
    return (
      <div className={`flex h-full w-full items-center justify-center bg-white p-3 ${className}`}>
        <CatalogueImage
          src={img.url}
          alt={img.alt || product.name}
          lazy={lazy}
          maxUpscale={maxUpscale}
          className={`h-full w-full object-contain ${imgClassName}`}
          fallback={<Placeholder product={product} />}
        />
      </div>
    );
  }
  return <Placeholder product={product} className={className} />;
}

function Placeholder({ product, className = '' }: { product: Product; className?: string }) {
  return (
    <div
      role="img"
      aria-label={`${product.name} — photo coming soon`}
      className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-navy-800 via-navy-900 to-navy-950 px-6 text-center ${className}`}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(rgba(255,255,255,.8) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.8) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
        }}
      />
      <BrandMark tone="dark" className="relative h-10 w-10 opacity-90" />
      <span className="relative mt-3 line-clamp-2 font-display text-sm font-semibold leading-snug text-white">
        {product.name}
      </span>
      <span className="relative mt-2 inline-flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-navy-300">
        <Camera className="h-3 w-3" aria-hidden />
        Photo coming soon
      </span>
    </div>
  );
}
