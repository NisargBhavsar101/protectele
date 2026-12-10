import { createContext, useContext, useState, type ReactNode } from 'react';

type EnquiryContextValue = {
  enquiryOpen: boolean;
  selectedProduct: string;
  openEnquiry: (product?: string) => void;
  closeEnquiry: () => void;
};

const EnquiryContext = createContext<EnquiryContextValue | null>(null);

export function EnquiryProvider({ children }: { children: ReactNode }) {
  const [enquiryOpen, setEnquiryOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState('');

  const openEnquiry = (product = '') => {
    setSelectedProduct(product);
    setEnquiryOpen(true);
  };
  const closeEnquiry = () => setEnquiryOpen(false);

  return (
    <EnquiryContext.Provider value={{ enquiryOpen, selectedProduct, openEnquiry, closeEnquiry }}>
      {children}
    </EnquiryContext.Provider>
  );
}

export function useEnquiry() {
  const ctx = useContext(EnquiryContext);
  if (!ctx) throw new Error('useEnquiry must be used within EnquiryProvider');
  return ctx;
}
