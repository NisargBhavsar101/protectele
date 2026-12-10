import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';

const IDLE_SIGN_OUT_MS = 30 * 60 * 1000;

export type AdminStatus =
  | { kind: 'local' } // no Supabase — edits stay in this browser
  | { kind: 'checking' }
  | { kind: 'signed-out' }
  | { kind: 'not-admin'; email: string }
  | { kind: 'admin'; email: string };

export function useAdminSession() {
  const [status, setStatus] = useState<AdminStatus>(supabase ? { kind: 'checking' } : { kind: 'local' });

  const evaluate = useCallback(async (session: Session | null) => {
    if (!supabase) return;
    if (!session) {
      setStatus({ kind: 'signed-out' });
      return;
    }
    const email = session.user.email ?? 'your account';
    const { data, error } = await supabase.rpc('is_admin');
    setStatus(!error && data === true ? { kind: 'admin', email } : { kind: 'not-admin', email });
  }, []);

  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getSession().then(({ data }) => evaluate(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      void evaluate(session);
    });
    return () => data.subscription.unsubscribe();
  }, [evaluate]);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) return null;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return error ? error.message : null;
  }, []);

  const signOut = useCallback(async () => {
    await supabase?.auth.signOut();
  }, []);

  // Sign out automatically after a period without activity, so an admin
  // session left open on a shared computer doesn't stay usable.
  const signedIn = status.kind === 'admin' || status.kind === 'not-admin';
  useEffect(() => {
    if (!signedIn) return;
    let timer: ReturnType<typeof setTimeout>;
    const arm = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void signOut(), IDLE_SIGN_OUT_MS);
    };
    const events = ['pointerdown', 'keydown', 'scroll', 'visibilitychange'] as const;
    events.forEach((ev) => window.addEventListener(ev, arm, { passive: true }));
    arm();
    return () => {
      clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, arm));
    };
  }, [signedIn, signOut]);

  return { status, signIn, signOut };
}
