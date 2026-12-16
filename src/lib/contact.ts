import type { EnquiryItem } from '@/enquiries/items';
import { itemsWhatsAppLines } from '@/enquiries/items';
import { company } from '@/config/company';

export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/${company.whatsappRaw}?text=${encodeURIComponent(message)}`;
}

export function buildTelUrl(phone: string): string {
  return `tel:${phone.replace(/\s/g, '')}`;
}

// wa.me links stop working reliably past a few thousand characters.
const WHATSAPP_MAX = 3000;

export function buildEnquiryWhatsAppMessage(opts: {
  items?: EnquiryItem[];
  /** Used when there are no items (e.g. "General enquiry"). */
  product?: string;
  quantity?: string;
  name?: string;
  company?: string;
  phone?: string;
  email?: string;
  message?: string;
}): string {
  const items = opts.items ?? [];
  const parts = [`Hello ${company.name}, I would like to enquire about:`, ''];
  if (items.length) {
    parts.push(...itemsWhatsAppLines(items));
  } else {
    parts.push(`Product: ${opts.product || 'General enquiry'}`);
    if (opts.quantity) parts.push(`Quantity: ${opts.quantity}`);
  }
  if (opts.message) parts.push('', `Requirement: ${opts.message}`);
  const contact = [
    opts.name && `Name: ${opts.name}`,
    opts.company && `Company: ${opts.company}`,
    opts.phone && `Mobile: ${opts.phone}`,
    opts.email && `Email: ${opts.email}`,
  ].filter(Boolean) as string[];
  if (contact.length) parts.push('', ...contact);
  const text = parts.join('\n');
  return text.length > WHATSAPP_MAX ? `${text.slice(0, WHATSAPP_MAX - 1)}…` : text;
}
