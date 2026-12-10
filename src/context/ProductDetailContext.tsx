import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { FacetSelection } from '@/catalogue/options';

type ProductDetailValue = {
  slug: string | null;
  /** Website filters active when the product was opened (preselects its configurator). */
  filters: FacetSelection;
  openDetail: (slug: string, filters?: FacetSelection) => void;
  closeDetail: () => void;
};

const ProductDetailContext = createContext<ProductDetailValue | null>(null);

const NO_FILTERS: FacetSelection = {};

export function ProductDetailProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{ slug: string | null; filters: FacetSelection }>({ slug: null, filters: NO_FILTERS });
  const openDetail = useCallback((slug: string, filters: FacetSelection = NO_FILTERS) => setState({ slug, filters }), []);
  const closeDetail = useCallback(() => setState({ slug: null, filters: NO_FILTERS }), []);
  const value = useMemo(
    () => ({ slug: state.slug, filters: state.filters, openDetail, closeDetail }),
    [state, openDetail, closeDetail]
  );

  return <ProductDetailContext.Provider value={value}>{children}</ProductDetailContext.Provider>;
}

export function useProductDetail() {
  const ctx = useContext(ProductDetailContext);
  if (!ctx) throw new Error('useProductDetail must be used within ProductDetailProvider');
  return ctx;
}
