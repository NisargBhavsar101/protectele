import { useEffect, useState } from 'react';
import { Menu, X, Phone } from 'lucide-react';
import { nav, company } from '@/config/company';
import { buildTelUrl } from '@/lib/contact';
import { useEnquiry } from '@/context/EnquiryContext';
import { BrandMark } from '@/components/BrandMark';

export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { openEnquiry } = useEnquiry();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const handleNav = (href: string) => {
    setMenuOpen(false);
    const el = document.querySelector(href);
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? 'bg-white/95 backdrop-blur-md shadow-card'
          : 'bg-white/80 backdrop-blur-sm'
      }`}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div
          className={`flex items-center justify-between transition-all duration-300 ${
            scrolled ? 'h-16' : 'h-20'
          }`}
        >
          {/* Logo */}
          <a
            href="#home"
            onClick={(e) => {
              e.preventDefault();
              handleNav('#home');
            }}
            className="flex items-center gap-2.5 shrink-0"
            aria-label="Protect Electricals home"
          >
            <BrandMark badge className="h-10 w-10 shrink-0 drop-shadow-sm" />
            <span className="flex flex-col leading-none">
              <span className="font-display text-base font-bold text-navy-900 sm:text-lg">
                Protect Electricals
              </span>
              <span className="hidden text-[10px] font-medium uppercase tracking-wider text-navy-400 sm:block">
                Since 1992 · Ahmedabad
              </span>
            </span>
          </a>

          {/* Desktop nav */}
          <nav className="hidden items-center gap-1 lg:flex">
            {nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.href);
                }}
                className="rounded-md px-3 py-2 text-sm font-medium text-navy-700 transition-colors hover:bg-navy-50 hover:text-accent-600"
              >
                {item.label}
              </a>
            ))}
          </nav>

          {/* Desktop CTAs */}
          <div className="hidden items-center gap-3 lg:flex">
            <a
              href={buildTelUrl(company.phones[0])}
              className="flex items-center gap-1.5 text-sm font-semibold text-navy-700 transition-colors hover:text-accent-600"
            >
              <Phone className="h-4 w-4" />
              {company.phones[0]}
            </a>
            <button
              onClick={() => openEnquiry()}
              className="rounded-lg bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 hover:shadow-card-hover active:scale-95"
            >
              Send Enquiry
            </button>
          </div>

          {/* Mobile toggle */}
          <button
            className="flex h-10 w-10 items-center justify-center rounded-lg text-navy-800 lg:hidden"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {menuOpen && (
        <div className="border-t border-navy-100 bg-white lg:hidden animate-fade-in">
          <nav className="mx-auto max-w-7xl space-y-1 px-4 py-4">
            {nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.href);
                }}
                className="block rounded-lg px-4 py-3 text-base font-medium text-navy-800 transition-colors hover:bg-navy-50"
              >
                {item.label}
              </a>
            ))}
            <button
              onClick={() => {
                setMenuOpen(false);
                openEnquiry();
              }}
              className="mt-2 w-full rounded-lg bg-accent-500 px-4 py-3 text-base font-semibold text-white shadow-glow"
            >
              Send Enquiry
            </button>
          </nav>
        </div>
      )}
    </header>
  );
}
