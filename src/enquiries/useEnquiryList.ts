import { useMemo } from 'react';
import { useEnquiry, type ListEntry } from '@/context/EnquiryContext';
import { useCatalogue } from '@/context/CatalogueContext';
import { resolveTarget, type EnquiryItem, type ResolvedTarget } from './items';

export interface ResolvedEntry extends ResolvedTarget {
  entry: ListEntry;
}

/**
 * The visitor's enquiry list joined with the live catalogue. Entries whose
 * product, model or brand is gone (or not loaded yet) are left out but kept in
 * storage, so a slow catalogue load never empties the list.
 */
export function useEnquiryList() {
  const { list } = useEnquiry();
  const { catalogue, index } = useCatalogue();
  return useMemo(() => {
    const entries: ResolvedEntry[] = [];
    for (const entry of list) {
      const r = resolveTarget(entry.target, catalogue, index);
      if (r) entries.push({ ...r, entry });
    }
    const items: EnquiryItem[] = entries.map((e) => ({ ...e.item, quantity: e.entry.quantity.trim() }));
    return { entries, items };
  }, [list, catalogue, index]);
}
