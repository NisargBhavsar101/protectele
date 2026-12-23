import { useCallback, useEffect, useRef, useState } from 'react';
import { enquirySubject, type Enquiry } from '@/enquiries/enquiries';

// Alerts for enquiries that arrive while the admin is open: a chime, a
// browser notification (when permission is granted) and an in-page toast.
//
// New enquiries are found by comparing each list update with the ids already
// seen, so it works however the update arrived (realtime event, catch-up
// reload after a reconnect, another tab in local mode). Each enquiry is
// announced once across all open admin tabs: tabs claim ids through a
// shared, lock-protected list in localStorage.

const SOUND_KEY = 'protect-electricals.admin.alert-sound';
const ALERTED_KEY = 'protect-electricals.admin.alerted';
const LOCK_NAME = 'protect-electricals.enquiry-alerts';
const TOAST_MS = 10_000;

export type AlertPermission = NotificationPermission | 'unsupported';

export interface EnquiryToast {
  id: string;
  title: string;
  body: string;
}

// ── Sound (Web Audio: no file to load, works offline) ───────────────────────

let audioCtx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (audioCtx) return audioCtx;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  audioCtx = new Ctx();
  return audioCtx;
}

/** Browsers only allow sound after the user has interacted with the page; unlock on the first click/key. */
function unlockAudioOnGesture() {
  const unlock = () => {
    const ctx = audio();
    if (ctx?.state === 'suspended') void ctx.resume();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
  return unlock;
}

export function playChime() {
  const ctx = audio();
  if (!ctx) return;
  if (ctx.state === 'suspended') void ctx.resume();
  const t0 = ctx.currentTime + 0.01;
  // Two rising notes (A5 → E6).
  for (const [freq, delay] of [[880, 0], [1318.5, 0.16]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0 + delay);
    gain.gain.exponentialRampToValueAtTime(0.3, t0 + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.7);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0 + delay);
    osc.stop(t0 + delay + 0.75);
  }
}

// ── Cross-tab de-duplication ────────────────────────────────────────────────

/** Returns the ids this tab should announce; records them so other tabs skip them. */
async function claimAlerts(ids: string[]): Promise<string[]> {
  const run = () => {
    let seen: string[] = [];
    try {
      const parsed = JSON.parse(localStorage.getItem(ALERTED_KEY) ?? '[]');
      if (Array.isArray(parsed)) seen = parsed;
    } catch {
      /* corrupt or blocked storage: announce anyway */
    }
    const fresh = ids.filter((id) => !seen.includes(id));
    if (fresh.length) {
      try {
        localStorage.setItem(ALERTED_KEY, JSON.stringify([...fresh, ...seen].slice(0, 300)));
      } catch {
        /* ignore */
      }
    }
    return fresh;
  };
  // Web Locks serialise the check-and-set across tabs of this site.
  if ('locks' in navigator && navigator.locks) return navigator.locks.request(LOCK_NAME, run);
  return run();
}

// ── Hook ────────────────────────────────────────────────────────────────────

const notificationsSupported = () => typeof window !== 'undefined' && 'Notification' in window;

export function useEnquiryAlerts(state: { list: Enquiry[]; ready: boolean }, onOpenEnquiries: () => void) {
  const { list, ready } = state;
  const [permission, setPermission] = useState<AlertPermission>(() =>
    notificationsSupported() ? Notification.permission : 'unsupported',
  );
  const [soundOn, setSoundOnState] = useState(() => {
    try {
      return localStorage.getItem(SOUND_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  const [toasts, setToasts] = useState<EnquiryToast[]>([]);

  const known = useRef<Set<string> | null>(null);
  // Never announce enquiries from before the admin was opened (minus a little clock slack).
  const openedAt = useRef(Date.now() - 2 * 60_000);
  const latest = useRef({ soundOn, permission, onOpenEnquiries });
  useEffect(() => {
    latest.current = { soundOn, permission, onOpenEnquiries };
  });

  useEffect(() => {
    const unlock = unlockAudioOnGesture();
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Follow permission changes made in the browser's site settings.
  useEffect(() => {
    if (!notificationsSupported() || !navigator.permissions?.query) return;
    let status: PermissionStatus | null = null;
    const update = () => setPermission(Notification.permission);
    navigator.permissions
      .query({ name: 'notifications' as PermissionName })
      .then((s) => {
        status = s;
        s.addEventListener('change', update);
      })
      .catch(() => undefined);
    return () => status?.removeEventListener('change', update);
  }, []);

  const dismiss = useCallback((id: string) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const announce = useCallback(
    (items: Enquiry[]) => {
      const { soundOn: sound, permission: perm, onOpenEnquiries: open } = latest.current;
      const fresh: EnquiryToast[] = items.map((e) => ({
        id: e.id,
        title: `New enquiry from ${e.fullName}`,
        body: [enquirySubject(e), e.companyName, e.phone].filter(Boolean).join(' · '),
      }));
      setToasts((t) => [...fresh, ...t].slice(0, 4));
      for (const t of fresh) setTimeout(() => dismiss(t.id), TOAST_MS);

      if (sound) playChime();

      if (perm === 'granted') {
        // A burst (e.g. after reconnecting) becomes one summary notification.
        const shown =
          fresh.length <= 3
            ? fresh.map((t) => ({ tag: `enquiry-${t.id}`, title: t.title, body: t.body }))
            : [{ tag: 'enquiry-batch', title: `${fresh.length} new enquiries`, body: fresh.map((t) => t.title.replace('New enquiry from ', '')).join(', ') }];
        for (const n of shown) {
          try {
            const note = new Notification(n.title, { body: n.body, tag: n.tag, icon: '/favicon.svg' });
            note.onclick = () => {
              window.focus();
              open();
              note.close();
            };
          } catch {
            // Some mobile browsers only allow notifications from a service worker; the toast still shows.
          }
        }
      }
    },
    [dismiss],
  );

  useEffect(() => {
    if (!ready) return;
    if (!known.current) {
      known.current = new Set(list.map((e) => e.id));
      return;
    }
    const seen = known.current;
    const fresh = list.filter((e) => !seen.has(e.id));
    if (fresh.length === 0) return;
    fresh.forEach((e) => seen.add(e.id));
    const due = fresh.filter((e) => e.status === 'new' && Date.parse(e.createdAt) >= openedAt.current);
    if (due.length === 0) return;
    void claimAlerts(due.map((e) => e.id)).then((ids) => {
      const mine = due.filter((e) => ids.includes(e.id));
      if (mine.length) announce(mine);
    });
  }, [list, ready, announce]);

  const requestPermission = useCallback(async () => {
    if (!notificationsSupported()) return;
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === 'granted') {
      try {
        new Notification('Enquiry alerts are on', { body: 'You will be notified here when a new enquiry arrives.', icon: '/favicon.svg', tag: 'enquiry-alerts-on' });
      } catch {
        /* ignore */
      }
    }
  }, []);

  const setSoundOn = useCallback((on: boolean) => {
    setSoundOnState(on);
    try {
      localStorage.setItem(SOUND_KEY, on ? 'on' : 'off');
    } catch {
      /* ignore */
    }
    if (on) playChime(); // preview, and unlocks audio with this click
  }, []);

  return { permission, requestPermission, soundOn, setSoundOn, toasts, dismiss };
}

export type EnquiryAlertsState = ReturnType<typeof useEnquiryAlerts>;
