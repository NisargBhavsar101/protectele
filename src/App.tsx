import { lazy, Suspense, useEffect, useState } from 'react';
import { EnquiryProvider, useEnquiry } from '@/context/EnquiryContext';
import { ProductDetailProvider, useProductDetail } from '@/context/ProductDetailContext';
import { AIProvider } from '@/context/AIContext';
import { CatalogueProvider } from '@/context/CatalogueContext';
import { Header } from '@/components/Header';
import { Hero } from '@/components/Hero';
import { TrustHighlights } from '@/components/TrustHighlights';
import { Products } from '@/components/Products';
import { FeaturedProducts } from '@/components/FeaturedProducts';
import { WhyChoose } from '@/components/WhyChoose';
import { About } from '@/components/About';
import { AuthorizedDealer } from '@/components/AuthorizedDealer';
import { Industries } from '@/components/Industries';
import { AIAssistantCTA } from '@/components/AIAssistantCTA';
import { EnquirySection } from '@/components/EnquirySection';
import { Contact } from '@/components/Contact';
import { Footer } from '@/components/Footer';
import { AIAssistant } from '@/components/AIAssistant';
import { FloatingActions } from '@/components/FloatingActions';

// Admin is code-split so public visitors never download the editor.
const AdminApp = lazy(() => import('@/admin/AdminApp').then((m) => ({ default: m.AdminApp })));

// The enquiry form and product details load after the page has rendered
// (prefetched when the browser is idle), keeping the first download small.
const loadEnquiryModal = () => import('@/components/EnquiryModal');
const loadDetailModal = () => import('@/components/ProductDetailModal');
const EnquiryModal = lazy(() => loadEnquiryModal().then((m) => ({ default: m.EnquiryModal })));
const ProductDetailModal = lazy(() => loadDetailModal().then((m) => ({ default: m.ProductDetailModal })));

/** Renders a dialog from its first opening on and keeps it mounted, so a half-filled form survives closing. */
function Overlays() {
  const { enquiryOpen } = useEnquiry();
  const { slug } = useProductDetail();
  const [wanted, setWanted] = useState({ enquiry: false, detail: false });

  useEffect(() => {
    if ((enquiryOpen && !wanted.enquiry) || (slug && !wanted.detail)) {
      setWanted((w) => ({ enquiry: w.enquiry || enquiryOpen, detail: w.detail || !!slug }));
    }
  }, [enquiryOpen, slug, wanted]);

  useEffect(() => {
    const prefetch = () => {
      void loadEnquiryModal();
      void loadDetailModal();
    };
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(prefetch, { timeout: 4000 });
    else setTimeout(prefetch, 2500);
  }, []);

  return (
    <Suspense fallback={null}>
      {wanted.enquiry && <EnquiryModal />}
      {wanted.detail && <ProductDetailModal />}
    </Suspense>
  );
}

// The admin opens at #/admin (works on any host). /admin is accepted too and
// rewritten to the hash form, so typing the plain address also works.
if (/^\/admin\/?$/i.test(window.location.pathname)) {
  history.replaceState(null, '', `/${window.location.hash.startsWith('#/admin') ? window.location.hash : '#/admin'}`);
}

const isAdminHash = () => window.location.hash.startsWith('#/admin');

function useIsAdminRoute() {
  const [admin, setAdmin] = useState(isAdminHash);
  useEffect(() => {
    const onHash = () => setAdmin(isAdminHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  // Keep the admin out of search results.
  useEffect(() => {
    const robots = document.querySelector<HTMLMetaElement>('meta[name="robots"]');
    if (!robots) return;
    const original = robots.content;
    if (admin) robots.content = 'noindex, nofollow';
    return () => {
      robots.content = original;
    };
  }, [admin]);
  return admin;
}

function Site() {
  return (
    <AIProvider>
      <EnquiryProvider>
        <ProductDetailProvider>
          {/* Bottom padding keeps content clear of the phone action bar (FloatingActions). */}
          <div className="min-h-screen bg-white pb-[calc(3.5rem+env(safe-area-inset-bottom))] lg:pb-0">
            <a
              href="#main"
              className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-navy-900 focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-card-hover"
            >
              Skip to main content
            </a>
            <Header />

            <main id="main" tabIndex={-1} className="outline-none">
              <Hero />
              <TrustHighlights />
              <Products />
              <FeaturedProducts />
              <WhyChoose />
              <About />
              <AuthorizedDealer />
              <Industries />
              <AIAssistantCTA />
              <EnquirySection />
              <Contact />
            </main>

            <Footer />

            {/* Overlays */}
            <Overlays />
            <FloatingActions />
            <AIAssistant />
          </div>
        </ProductDetailProvider>
      </EnquiryProvider>
    </AIProvider>
  );
}

function App() {
  const isAdmin = useIsAdminRoute();

  return (
    <CatalogueProvider>
      {isAdmin ? (
        <Suspense fallback={<div className="min-h-screen bg-navy-50" />}>
          <AdminApp />
        </Suspense>
      ) : (
        <Site />
      )}
    </CatalogueProvider>
  );
}

export default App;
