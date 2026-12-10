import { useCallback, useEffect, useRef, useState } from 'react';
import { enquiries, type Enquiry } from '@/enquiries/enquiries';

/** Enquiry list for the admin, kept up to date in real time when Supabase is connected. */
export function useEnquiries(enabled: boolean) {
  const [list, setList] = useState<Enquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>();

  const reload = useCallback(async () => {
    try {
      setList(await enquiries.list());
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
    const unsubscribe = enquiries.subscribe(() => {
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 300);
    });
    return () => {
      clearTimeout(timer.current);
      unsubscribe();
    };
  }, [enabled, reload]);

  return { list, loading, error, reload, newCount: list.filter((e) => e.status === 'new').length };
}

export type EnquiriesState = ReturnType<typeof useEnquiries>;
