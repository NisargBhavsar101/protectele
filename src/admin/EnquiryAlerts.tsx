import { Bell, BellOff, BellRing, MessageSquare, Volume2, VolumeX, X } from 'lucide-react';
import type { EnquiryAlertsState } from './useEnquiryAlerts';
import { btn } from './ui';

/** Top-bar controls: turn on browser notifications, mute the chime. */
export function AlertControls({ alerts }: { alerts: EnquiryAlertsState }) {
  const { permission, requestPermission, soundOn, setSoundOn } = alerts;
  return (
    <div className="flex items-center gap-1">
      {permission === 'default' && (
        <button type="button" onClick={() => void requestPermission()} className={`${btn.ghost} text-accent-600`} title="Get a browser notification when a new enquiry arrives">
          <BellRing className="h-4 w-4" />
          <span className="hidden sm:inline">Enable alerts</span>
        </button>
      )}
      {permission === 'granted' && (
        <span className={btn.icon} title="Browser notifications are on for new enquiries" aria-label="Browser notifications on">
          <Bell className="h-4 w-4 text-green-600" />
        </span>
      )}
      {permission === 'denied' && (
        <span
          className={btn.icon}
          title="Browser notifications are blocked. Allow them in this site's settings (the icon left of the address bar), then reload."
          aria-label="Browser notifications blocked"
        >
          <BellOff className="h-4 w-4" />
        </span>
      )}
      <button
        type="button"
        onClick={() => setSoundOn(!soundOn)}
        className={btn.icon}
        aria-pressed={soundOn}
        title={soundOn ? 'Sound on for new enquiries (click to mute)' : 'Sound muted (click to turn on)'}
        aria-label={soundOn ? 'Mute enquiry sound' : 'Turn on enquiry sound'}
      >
        {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** In-page pop-ups for new enquiries (shown whether or not browser notifications are allowed). */
export function AlertToasts({ alerts, onOpen }: { alerts: EnquiryAlertsState; onOpen: () => void }) {
  const { toasts, dismiss } = alerts;
  return (
    <div aria-live="polite" className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} role="status" className="pointer-events-auto flex items-start gap-3 rounded-xl border border-accent-200 bg-white p-3.5 shadow-2xl">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent-50 text-accent-600">
            <MessageSquare className="h-4 w-4" />
          </span>
          <button
            type="button"
            className="min-w-0 flex-1 text-left"
            onClick={() => {
              onOpen();
              dismiss(t.id);
            }}
          >
            <span className="block truncate text-sm font-bold text-navy-900">{t.title}</span>
            <span className="mt-0.5 block truncate text-xs text-navy-500">{t.body}</span>
            <span className="mt-1 block text-xs font-semibold text-accent-600">View enquiry →</span>
          </button>
          <button type="button" onClick={() => dismiss(t.id)} className={btn.icon} aria-label="Dismiss">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
