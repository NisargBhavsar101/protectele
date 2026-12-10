import { Phone, MessageCircle, MapPin, Clock, Mail, Navigation, Send, Building } from 'lucide-react';
import { company } from '@/config/company';
import { buildTelUrl, buildWhatsAppUrl } from '@/lib/contact';
import { useEnquiry } from '@/context/EnquiryContext';
import { track } from '@/lib/analytics';
import { useReveal } from '@/hooks/useReveal';

export function Contact() {
  const { openEnquiry } = useEnquiry();
  const { ref, visible } = useReveal();

  const waMsg = `Hello ${company.name}, I would like to enquire about your products.`;

  return (
    <section id="contact" ref={ref} className="bg-navy-50/50 py-20 lg:py-28">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className={`reveal ${visible ? 'is-visible' : ''} mx-auto max-w-2xl text-center`}>
          <span className="text-sm font-semibold uppercase tracking-wider text-accent-600">
            Contact
          </span>
          <h2 className="mt-3 text-3xl font-bold text-navy-900 sm:text-4xl">Get In Touch</h2>
          <p className="mt-4 text-navy-600">
            Visit our store, call us, or send an enquiry — we're here to help with your electrical
            and automation product needs.
          </p>
        </div>

        <div className={`reveal ${visible ? 'is-visible' : ''} mt-12 grid gap-6 lg:grid-cols-2`}>
          {/* Left: contact info */}
          <div className="space-y-4">
            {/* Address */}
            <div className="rounded-2xl border border-navy-100 bg-white p-6 shadow-card">
              <div className="flex gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-accent-400">
                  <MapPin className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-semibold text-navy-900">Address</h3>
                  <p className="mt-1 text-sm leading-relaxed text-navy-600">{company.address.full}</p>
                  <a
                    href={company.mapsDirectionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-accent-600 hover:text-accent-700"
                  >
                    <Navigation className="h-4 w-4" />
                    Get Directions
                  </a>
                </div>
              </div>
            </div>

            {/* Phone */}
            <div className="rounded-2xl border border-navy-100 bg-white p-6 shadow-card">
              <div className="flex gap-4">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-navy-900 text-accent-400">
                  <Phone className="h-5 w-5" />
                </div>
                <div className="flex-1">
                  <h3 className="font-display text-base font-semibold text-navy-900">Phone</h3>
                  <div className="mt-2 space-y-1.5">
                    {company.phones.map((phone) => (
                      <a
                        key={phone}
                        href={buildTelUrl(phone)}
                        onClick={() => track('phone_clicked', { phone })}
                        className="block text-sm font-medium text-navy-700 transition-colors hover:text-accent-600"
                      >
                        {phone}
                      </a>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Email + Hours */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="rounded-2xl border border-navy-100 bg-white p-6 shadow-card">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-50 text-navy-600">
                    <Mail className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-sm font-semibold text-navy-900">Email</h3>
                </div>
                <p className="mt-3 text-sm text-navy-600">
                  {company.email === 'Coming Soon' ? (
                    <span className="font-medium text-navy-500">Coming Soon</span>
                  ) : (
                    <a href={`mailto:${company.email}`} className="hover:text-accent-600">
                      {company.email}
                    </a>
                  )}
                </p>
              </div>

              <div className="rounded-2xl border border-navy-100 bg-white p-6 shadow-card">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-navy-50 text-navy-600">
                    <Clock className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-sm font-semibold text-navy-900">Business Hours</h3>
                </div>
                <p className="mt-3 text-sm font-medium text-navy-700">{company.hours}</p>
                <p className="text-sm text-navy-500">{company.days}</p>
              </div>
            </div>

            {/* CTAs */}
            <div className="grid gap-3 sm:grid-cols-3">
              <a
                href={buildTelUrl(company.phones[0])}
                onClick={() => track('phone_clicked', { source: 'contact' })}
                className="flex items-center justify-center gap-2 rounded-lg bg-navy-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-navy-800"
              >
                <Phone className="h-4 w-4" />
                Call Now
              </a>
              <a
                href={buildWhatsAppUrl(waMsg)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => track('whatsapp_clicked', { source: 'contact' })}
                className="flex items-center justify-center gap-2 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm font-semibold text-green-700 transition-colors hover:bg-green-100"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </a>
              <button
                onClick={() => openEnquiry()}
                className="flex items-center justify-center gap-2 rounded-lg bg-accent-500 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-600"
              >
                <Send className="h-4 w-4" />
                Send Enquiry
              </button>
            </div>
          </div>

          {/* Right: map */}
          <div className="overflow-hidden rounded-2xl border border-navy-100 bg-white shadow-card">
            <div className="flex items-center gap-2 border-b border-navy-100 px-5 py-4">
              <Building className="h-5 w-5 text-accent-600" />
              <h3 className="font-display text-base font-semibold text-navy-900">Our Location</h3>
            </div>
            <iframe
              title="Protect Electricals location on Google Maps"
              src={company.mapEmbedUrl}
              className="h-full min-h-[400px] w-full"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
              allowFullScreen
            />
          </div>
        </div>
      </div>
    </section>
  );
}
