import { Phone, Send } from 'lucide-react';
import { WhatsAppIcon } from './WhatsAppIcon';
import { AssistantAvatar } from './AssistantIcon';
import { useAI } from '@/context/AIContext';
import { company } from '@/config/company';
import { buildEnquiryWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from '@/lib/contact';
import { useEnquiryList } from '@/enquiries/useEnquiryList';
import { useEnquiry } from '@/context/EnquiryContext';
import { track } from '@/lib/analytics';

/**
 * Phone/tablet action bar: Call, WhatsApp, Enquire and the AI assistant, always in reach.
 * It is docked to the bottom edge (the page reserves space for it, see App),
 * so unlike floating bubbles it never covers buttons or product filters.
 */
export function FloatingActions() {
  const { items } = useEnquiryList();
  const { openEnquiry } = useEnquiry();
  const { setOpen: setAssistantOpen } = useAI();
  // Products already in the enquiry list go into the WhatsApp message.
  const waMsg = items.length
    ? buildEnquiryWhatsAppMessage({ items })
    : `Hello ${company.name}, I would like to enquire about your products.`;

  const item =
    'flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold transition-colors active:bg-navy-50';

  return (
    <nav
      aria-label="Quick contact"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-navy-100 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_rgba(11,31,58,0.08)] backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto flex max-w-xl items-stretch">
        <a
          href={buildTelUrl(company.phones[0])}
          onClick={() => track('phone_clicked', { source: 'bottom_bar' })}
          className={`${item} text-navy-800`}
        >
          <Phone className="h-5 w-5 text-accent-600" aria-hidden />
          Call
        </a>
        <a
          href={buildWhatsAppUrl(waMsg)}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('whatsapp_clicked', { source: 'bottom_bar' })}
          className={`${item} text-navy-800`}
        >
          <WhatsAppIcon className="h-5 w-5 text-[#1DAA61]" />
          WhatsApp
        </a>
        <button type="button" onClick={() => openEnquiry()} className={`${item} text-navy-800`}>
          <Send className="h-5 w-5 text-accent-600" aria-hidden />
          {items.length ? `Enquiry (${items.length})` : 'Enquire'}
        </button>
        <button
          type="button"
          onClick={() => setAssistantOpen(true)}
          className={`${item} text-navy-800`}
          aria-haspopup="dialog"
        >
          <AssistantAvatar size="sm" className="!h-5 !w-5 !rounded-md" />
          Ask AI
        </button>
      </div>
    </nav>
  );
}
