import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { targetKey, type EnquiryTarget } from '@/enquiries/items';

// The visitor's enquiry list: products, models and brands collected while
// browsing, each with a quantity. Kept in this browser so it survives a reload
// and is sent together in one enquiry (form or WhatsApp).

export interface ListEntry {
  key: string;
  target: EnquiryTarget;
  quantity: string;
}

type EnquiryContextValue = {
  enquiryOpen: boolean;
  list: ListEntry[];
  /** Add (if not already listed) and open the enquiry form. No target opens it with the current list. */
  openEnquiry: (target?: EnquiryTarget | EnquiryTarget[]) => void;
  closeEnquiry: () => void;
  /** Add to the list without opening the form. Returns false when it was already listed. */
  addToList: (target: EnquiryTarget) => boolean;
  removeFromList: (key: string) => void;
  toggleInList: (target: EnquiryTarget) => void;
  isInList: (target: EnquiryTarget) => boolean;
  setQuantity: (key: string, quantity: string) => void;
  clearList: () => void;
};

const EnquiryContext = createContext<EnquiryContextValue | null>(null);

const STORAGE_KEY = 'protect-electricals.enquiry-list.v1';
const MAX_ITEMS = 50;

function load(): ListEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as ListEntry[];
    return Array.isArray(raw) ? raw.filter((e) => e && e.target && typeof e.key === 'string').slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

const withTarget = (list: ListEntry[], t: EnquiryTarget): ListEntry[] => {
  const key = targetKey(t);
  if (list.some((e) => e.key === key) || list.length >= MAX_ITEMS) return list;
  return [...list, { key, target: t, quantity: '' }];
};

export function EnquiryProvider({ children }: { children: ReactNode }) {
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [list, setList] = useState<ListEntry[]>(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {
      // Storage full or disabled: the list still works for this visit.
    }
  }, [list]);

  // Keep several open tabs in step.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setList(load());
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const openEnquiry = useCallback((target?: EnquiryTarget | EnquiryTarget[]) => {
    const targets = target ? (Array.isArray(target) ? target : [target]) : [];
    if (targets.length) setList((l) => targets.reduce(withTarget, l));
    setEnquiryOpen(true);
  }, []);

  const closeEnquiry = useCallback(() => setEnquiryOpen(false), []);

  const isInList = useCallback((t: EnquiryTarget) => list.some((e) => e.key === targetKey(t)), [list]);

  const addToList = useCallback(
    (t: EnquiryTarget) => {
      const added = !isInList(t);
      setList((l) => withTarget(l, t));
      return added;
    },
    [isInList]
  );

  const removeFromList = useCallback((key: string) => setList((l) => l.filter((e) => e.key !== key)), []);

  const toggleInList = useCallback(
    (t: EnquiryTarget) => {
      const key = targetKey(t);
      setList((l) => (l.some((e) => e.key === key) ? l.filter((e) => e.key !== key) : withTarget(l, t)));
    },
    []
  );

  const setQuantity = useCallback(
    (key: string, quantity: string) => setList((l) => l.map((e) => (e.key === key ? { ...e, quantity: quantity.slice(0, 60) } : e))),
    []
  );

  const clearList = useCallback(() => setList([]), []);

  const value = useMemo(
    () => ({ enquiryOpen, list, openEnquiry, closeEnquiry, addToList, removeFromList, toggleInList, isInList, setQuantity, clearList }),
    [enquiryOpen, list, openEnquiry, closeEnquiry, addToList, removeFromList, toggleInList, isInList, setQuantity, clearList]
  );

  return <EnquiryContext.Provider value={value}>{children}</EnquiryContext.Provider>;
}

export function useEnquiry() {
  const ctx = useContext(EnquiryContext);
  if (!ctx) throw new Error('useEnquiry must be used within EnquiryProvider');
  return ctx;
}
