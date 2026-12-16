import { MessageCircle, Phone } from 'lucide-react';
import { company } from '@/config/company';
import { buildEnquiryWhatsAppMessage, buildTelUrl, buildWhatsAppUrl } from '@/lib/contact';
import { useEnquiryList } from '@/enquiries/useEnquiryList';
import { track } from '@/lib/analytics';

export function FloatingActions() {
  const { items } = useEnquiryList();
  // Products already in the enquiry list go into the WhatsApp message.
  const waMsg = items.length
    ? buildEnquiryWhatsAppMessage({ items })
    : `Hello ${company.name}, I would like to enquire about your products.`;

  return (
    <div className="fixed bottom-6 left-6 z-40 flex flex-col gap-3 lg:hidden">
      <a
        href={buildWhatsAppUrl(waMsg)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => track('whatsapp_clicked', { source: 'floating' })}
        className="flex h-12 w-12 items-center justify-center rounded-full bg-green-500 text-white shadow-card-hover transition-transform hover:scale-105 active:scale-95"
        aria-label="Chat on WhatsApp"
      >
        <MessageCircle className="h-6 w-6" />
      </a>
      <a
        href={buildTelUrl(company.phones[0])}
        onClick={() => track('phone_clicked', { source: 'floating' })}
        className="flex h-12 w-12 items-center justify-center rounded-full bg-accent-500 text-white shadow-card-hover transition-transform hover:scale-105 active:scale-95"
        aria-label="Call now"
      >
        <Phone className="h-6 w-6" />
      </a>
    </div>
  );
}
