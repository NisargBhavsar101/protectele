import { Phone, MapPin, Phone as PhoneIcon } from 'lucide-react';
import { company, nav } from '@/config/company';
import { buildTelUrl } from '@/lib/contact';
import { BrandMark } from '@/components/BrandMark';

export function Footer() {
  const handleNav = (href: string) => {
    document.querySelector(href)?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <footer className="bg-navy-950 text-navy-300">
      <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-10 lg:grid-cols-4">
          {/* Brand */}
          <div className="lg:col-span-1">
            <div className="flex items-center gap-2.5">
              <BrandMark tone="dark" className="h-10 w-10 shrink-0" />
              <span className="font-display text-lg font-bold text-white">{company.name}</span>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-navy-400">
              {company.tagline}
            </p>
            <p className="mt-3 text-sm text-navy-500">Established {company.establishedYear}</p>
          </div>

          {/* Links */}
          <div>
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-white">
              Quick Links
            </h3>
            <ul className="mt-4 space-y-2.5">
              {nav.map((item) => (
                <li key={item.href}>
                  <a
                    href={item.href}
                    onClick={(e) => {
                      e.preventDefault();
                      handleNav(item.href);
                    }}
                    className="text-sm text-navy-400 transition-colors hover:text-accent-400"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-white">
              Contact
            </h3>
            <ul className="mt-4 space-y-3">
              {company.phones.map((phone) => (
                <li key={phone}>
                  <a
                    href={buildTelUrl(phone)}
                    className="flex items-center gap-2 text-sm text-navy-400 transition-colors hover:text-accent-400"
                  >
                    <PhoneIcon className="h-4 w-4 shrink-0" />
                    {phone}
                  </a>
                </li>
              ))}
              <li className="flex items-start gap-2 text-sm text-navy-400">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{company.address.full}</span>
              </li>
            </ul>
          </div>

          {/* Dealer */}
          <div>
            <h3 className="font-display text-sm font-semibold uppercase tracking-wider text-white">
              Authorized Dealer
            </h3>
            <ul className="mt-4 space-y-2.5">
              {company.dealers.map((d) => (
                <li key={d} className="flex items-center gap-2 text-sm text-navy-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-accent-500" />
                  {d}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex items-center gap-2 text-sm text-navy-500">
              <Phone className="h-4 w-4" />
              <span>{company.hours}</span>
            </div>
          </div>
        </div>

        <div className="mt-12 border-t border-white/10 pt-6">
          <p className="text-center text-xs text-navy-500">
            © 2026 {company.name}. All Rights Reserved.
            <span className="mx-2 text-navy-700">·</span>
            <a href="#/admin" className="font-medium text-navy-400 transition-colors hover:text-white">
              Admin
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}
