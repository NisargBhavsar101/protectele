import { company } from '@/config/company';

export function buildWhatsAppUrl(message: string): string {
  return `https://wa.me/${company.whatsappRaw}?text=${encodeURIComponent(message)}`;
}

export function buildTelUrl(phone: string): string {
  return `tel:${phone.replace(/\s/g, '')}`;
}

export function buildEnquiryWhatsAppMessage(opts: {
  name?: string;
  product?: string;
  quantity?: string;
  message?: string;
}): string {
  const parts = [
    'Hello Protect Electricals, I would like to enquire about:',
    '',
    `Product: ${opts.product || 'General enquiry'}`,
  ];
  if (opts.quantity) parts.push(`Quantity: ${opts.quantity}`);
  if (opts.name) parts.push(`Name: ${opts.name}`);
  if (opts.message) parts.push(`Requirement: ${opts.message}`);
  return parts.join('\n');
}
