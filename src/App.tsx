import { lazy, Suspense, useEffect, useState } from 'react';
import { EnquiryProvider } from '@/context/EnquiryContext';
import { ProductDetailProvider } from '@/context/ProductDetailContext';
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
import { EnquiryModal } from '@/components/EnquiryModal';
import { ProductDetailModal } from '@/components/ProductDetailModal';
import { AIAssistant } from '@/components/AIAssistant';
import { FloatingActions } from '@/components/FloatingActions';

// Admin is code-split so public visitors never download the editor.
const AdminApp = lazy(() => import('@/admin/AdminApp').then((m) => ({ default: m.AdminApp })));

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
  return admin;
}

function Site() {
  return (
    <AIProvider>
      <EnquiryProvider>
        <ProductDetailProvider>
          <div className="min-h-screen bg-white">
            <Header />

            <main>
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
            <EnquiryModal />
            <ProductDetailModal />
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
