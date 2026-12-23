import { useCallback, useEffect, useRef, useState } from 'react';
import { enquiries, type Enquiry } from '@/enquiries/enquiries';

/** Enquiry list for the admin, kept up to date in real time when Supabase is connected. */
export function useEnquiries(enabled: boolean) {
  const [list, setList] = useState<Enquiry[]>([]);
  const [loading, setLoading] = useState(true);
  /** True after the first successful load: until then an empty list means "unknown", not "none". */
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const reload = useCallback(async () => {
    try {
      setList(await enquiries.list());
      setReady(true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load enquiries.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const scheduleReload = () => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 300);
    };
    const unsubscribe = enquiries.subscribe((change) => {
      // Show a new enquiry (and bump the badge) straight from the realtime
      // event; the reload that follows fills in anything the event lacks.
      if (change.type === 'insert') {
        setList((prev) => (prev.some((e) => e.id === change.enquiry.id) ? prev : [change.enquiry, ...prev]));
      }
      scheduleReload();
    });
    // Background tabs can lose the realtime socket; catch up on return.
    const onVisible = () => document.visibilityState === 'visible' && scheduleReload();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener('visibilitychange', onVisible);
      unsubscribe();
    };
  }, [enabled, reload]);

  return { list, loading, ready, error, reload, newCount: list.filter((e) => e.status === 'new').length };
}

export type EnquiriesState = ReturnType<typeof useEnquiries>;
