// Lightweight analytics event layer.
// Replace the handlers with real provider calls (GA4, Meta Pixel, etc.)
// without touching UI code. No real IDs are configured here.

export type AnalyticsEvent =
  | 'product_viewed'
  | 'enquiry_started'
  | 'enquiry_submitted'
  | 'whatsapp_clicked'
  | 'phone_clicked'
  | 'ai_assistant_opened'
  | 'ai_enquiry_generated';

export function track(event: AnalyticsEvent, payload?: Record<string, unknown>): void {
  // Integration point — wire to your analytics provider.
  if (typeof window !== 'undefined') {
    // eslint-disable-next-line no-console
    console.debug('[analytics]', event, payload);
  }
}
