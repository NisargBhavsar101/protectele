import { useEffect, useState } from 'react';
import { Menu, X, Phone, ShoppingBag } from 'lucide-react';
import { nav, company } from '@/config/company';
import { buildTelUrl } from '@/lib/contact';
import { useEnquiry } from '@/context/EnquiryContext';
import { BrandMark } from '@/components/BrandMark';
import { useEnquiryList } from '@/enquiries/useEnquiryList';

/** Opens the enquiry form with the products collected so far. Hidden while the list is empty. */
function EnquiryListButton({ count, onClick }: { count: number; onClick: () => void }) {
  if (count === 0) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-navy-200 bg-white text-navy-700 transition-colors hover:border-accent-300 hover:text-accent-600"
      aria-label={`Enquiry list: ${count} item${count > 1 ? 's' : ''}`}
      title="Your enquiry list"
    >
      <ShoppingBag className="h-5 w-5" />
      <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent-500 px-1 text-[11px] font-bold text-white">
        {count}
      </span>
    </button>
  );
}

export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const { openEnquiry } = useEnquiry();
  const listCount = useEnquiryList().entries.length;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenuOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen]);

  const handleNav = (href: string) => {
    setMenuOpen(false);
    const el = document.querySelector(href);
    el?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? 'bg-white/95 shadow-card backdrop-blur-md'
          : 'border-b border-navy-100 bg-white'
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
              <span className="hidden text-[11px] font-medium uppercase tracking-wider text-navy-400 sm:block">
                Since 1992 · Ahmedabad
              </span>
            </span>
          </a>

          {/* Desktop nav */}
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main">
            {nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  handleNav(item.href);
                }}
                className="whitespace-nowrap rounded-md px-2.5 py-2 text-sm font-medium text-navy-700 xl:px-3 transition-colors hover:bg-navy-50 hover:text-accent-600"
              >
                {item.href === '#why' ? (
                  <>
                    <span className="xl:hidden">Why Us</span>
                    <span className="hidden xl:inline">{item.label}</span>
                  </>
                ) : (
                  item.label
                )}
              </a>
            ))}
          </nav>

          {/* Desktop CTAs */}
          <div className="hidden items-center gap-3 lg:flex">
            <a
              href={buildTelUrl(company.phones[0])}
              className="flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-semibold text-navy-700 transition-colors hover:text-accent-600 max-xl:w-10 max-xl:border max-xl:border-navy-200 max-xl:hover:border-accent-300"
              aria-label={`Call ${company.phones[0]}`}
            >
              <Phone className="h-4 w-4 shrink-0" />
              <span className="hidden xl:inline">{company.phones[0]}</span>
            </a>
            <EnquiryListButton count={listCount} onClick={() => openEnquiry()} />
            <button
              type="button"
              onClick={() => openEnquiry()}
              className="whitespace-nowrap rounded-lg bg-accent-500 px-4 py-2.5 text-sm font-semibold text-white shadow-glow transition-all hover:bg-accent-600 hover:shadow-card-hover active:scale-95"
            >
              Send Enquiry
            </button>
          </div>

          {/* Mobile toggle */}
          <div className="flex items-center gap-2 lg:hidden">
            <EnquiryListButton count={listCount} onClick={() => openEnquiry()} />
            <button
              className="flex h-10 w-10 items-center justify-center rounded-lg text-navy-800"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
            >
              {menuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile menu */}
      {menuOpen && (
        <div id="mobile-menu" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-navy-100 bg-white lg:hidden animate-fade-in">
          <nav className="mx-auto max-w-7xl space-y-1 px-4 py-4" aria-label="Main">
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
