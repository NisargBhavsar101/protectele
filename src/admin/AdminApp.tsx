import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  Database, Download, ExternalLink, FileSpreadsheet, FolderTree, HardDrive, Images, LayoutDashboard, Layers, Loader2,   LogOut, Menu, MessageSquare, Package, RotateCcw, ShieldAlert, Tag, X, } from 'lucide-react';
import type { Product } from '@/catalogue/types';
import { useCatalogue } from '@/context/CatalogueContext';
import { hasLocalEdits, resetLocalCatalogue } from '@/catalogue/localRepository';
import { company } from '@/config/company';
import { useAdminSession, type AdminStatus } from './useAdminSession';
import { ProductList } from './ProductList';
import { ProductEditor, blankProduct } from './ProductEditor';
import { TaxonomyManager } from './TaxonomyManager';
import { ImagesTab } from './ImagesTab';
import { ImportExport } from './ImportExport';
import { EnquiriesTab } from './EnquiriesTab';
import { Dashboard } from './Dashboard';
import { useEnquiries } from './useEnquiries';
import { useEnquiryAlerts } from './useEnquiryAlerts';
import { AlertControls, AlertToasts } from './EnquiryAlerts';
import { adminHash, parseAdminHash, type AdminSection } from './sections';
import { btn, ConfirmButton, Field, TextInput } from './ui';
import { BrandMark } from '@/components/BrandMark';

interface NavItem {
  id: AdminSection;
  label: string;
  icon: ReactNode;
  description: string;
}

const NAV: { group: string; items: NavItem[] }[] = [
  {
    group: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="h-4 w-4" />, description: 'Summary of your catalogue and enquiries' }],
  },
  {
    group: 'Catalogue',
    items: [
      { id: 'products', label: 'Products', icon: <Package className="h-4 w-4" />, description: 'Add, edit, feature and delete products, models, specifications and photos' },
      { id: 'categories', label: 'Categories', icon: <FolderTree className="h-4 w-4" />, description: 'Groups that organise products on the website' },
      { id: 'brands', label: 'Brands', icon: <Tag className="h-4 w-4" />, description: 'Manufacturers, logos and authorised-dealer status' },
      { id: 'families', label: 'Families', icon: <Layers className="h-4 w-4" />, description: 'Product lines / series within a category' },
    ],
  },
  {
    group: 'Content',
    items: [{ id: 'images', label: 'Images', icon: <Images className="h-4 w-4" />, description: 'Product photos, brand pictures and home page images' }],
  },
  {
    group: 'Customers',
    items: [{ id: 'enquiries', label: 'Enquiries', icon: <MessageSquare className="h-4 w-4" />, description: 'Requests sent from the website enquiry form' }],
  },
  {
    group: 'Tools',
    items: [{ id: 'import', label: 'Import / Export', icon: <FileSpreadsheet className="h-4 w-4" />, description: 'Bulk edit products with Excel or CSV' }],
  },
];
const ALL_ITEMS = NAV.flatMap((g) => g.items);

function LoginForm({ onSignIn }: { onSignIn: (email: string, password: string) => Promise<string | null> }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(await onSignIn(email, password));
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="w-full max-w-sm rounded-2xl border border-navy-100 bg-white p-7 shadow-card">
      <BrandMark badge className="h-12 w-12" title={company.name} />
      <h1 className="mt-4 font-display text-xl font-bold text-navy-900">Admin sign in</h1>
      <p className="mt-1 text-sm text-navy-500">Manage the {company.name} website.</p>
      <div className="mt-6 space-y-4">
        <Field label="Email" htmlFor="admin-email">
          <TextInput id="admin-email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Password" htmlFor="admin-password">
          <TextInput id="admin-password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
      </div>
      {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <button type="submit" className={`${btn.primary} mt-6 w-full`} disabled={busy}>
        {busy && <Loader2 className="h-4 w-4 animate-spin" />}
        Sign in
      </button>
      <a href="/" className="mt-4 block text-center text-xs font-semibold text-navy-500 hover:text-navy-800">
        ← Back to website
      </a>
    </form>
  );
}

function exportCatalogue(data: unknown) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `protect-catalogue-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function ModeBadge({ mode }: { mode: 'local' | 'supabase' }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
        mode === 'supabase' ? 'bg-green-500/15 text-green-300' : 'bg-amber-500/15 text-amber-300'
      }`}
    >
      {mode === 'supabase' ? <Database className="h-3 w-3" /> : <HardDrive className="h-3 w-3" />}
      {mode === 'supabase' ? 'Live database' : 'Local mode'}
    </span>
  );
}

function Sidebar({
  section,
  go,
  newEnquiries,
  status,
  mode,
  onSignOut,
}: {
  section: AdminSection;
  go: (s: AdminSection) => void;
  newEnquiries: number;
  status: AdminStatus;
  mode: 'local' | 'supabase';
  onSignOut: () => void;
}) {
  return (
    <div className="flex h-full flex-col bg-navy-950 text-white">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <BrandMark tone="dark" className="h-9 w-9 shrink-0" />
        <div className="min-w-0">
          <p className="truncate font-display text-sm font-bold">{company.name}</p>
          <p className="text-[11px] text-navy-300">Admin dashboard</p>
        </div>
      </div>

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2" aria-label="Admin sections">
        {NAV.map((g) => (
          <div key={g.group}>
            <p className="px-3 pb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-navy-400">{g.group}</p>
            <ul className="space-y-0.5">
              {g.items.map((item) => {
                const active = section === item.id;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => go(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        active ? 'bg-white/10 text-white' : 'text-navy-200 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className={active ? 'text-accent-400' : 'text-navy-400'}>{item.icon}</span>
                      {item.label}
                      {item.id === 'enquiries' && newEnquiries > 0 && (
                        <span className="ml-auto inline-flex min-w-[1.25rem] justify-center rounded-full bg-accent-500 px-1.5 text-[11px] font-bold tabular-nums text-white">
                          {newEnquiries}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="space-y-3 border-t border-white/10 px-5 py-4">
        <a href="/" target="_blank" rel="noopener" className="flex items-center gap-2 text-sm font-medium text-navy-200 hover:text-white">
          <ExternalLink className="h-4 w-4" />
          View website
        </a>
        <ModeBadge mode={mode} />
        {(status.kind === 'admin' || status.kind === 'not-admin') && (
          <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-xs text-navy-300">{status.email}</span>
            <button type="button" onClick={onSignOut} className="flex items-center gap-1 text-xs font-semibold text-navy-200 hover:text-white">
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function AdminApp() {
  const { status, signIn, signOut } = useAdminSession();
  const { catalogue, loading, error, mode, refresh } = useCatalogue();
  const [route, setRoute] = useState(() => parseAdminHash(window.location.hash));
  const [editing, setEditing] = useState<{ product: Product; isNew: boolean } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  const canEdit = status.kind === 'admin' || status.kind === 'local';
  const enquiryState = useEnquiries(canEdit);
  const section = route.section;

  // The section lives in the URL (#/admin/products), so refresh and the back button work.
  useEffect(() => {
    const onHash = () => {
      setRoute(parseAdminHash(window.location.hash));
      setEditing(null);
      setMenuOpen(false);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const go = useCallback((s: AdminSection, action?: 'new') => {
    const hash = adminHash(s, action);
    if (window.location.hash === hash) {
      setEditing(null);
      setRoute({ section: s, action });
    } else {
      window.location.hash = hash;
    }
  }, []);

  const editProduct = useCallback((p: Product) => setEditing({ product: structuredClone(p), isNew: false }), []);

  // "Add product" shortcut: open a blank editor once the catalogue is loaded.
  useEffect(() => {
    if (!canEdit || loading || section !== 'products' || route.action !== 'new') return;
    setEditing({ product: blankProduct(catalogue.categories[0]?.id), isNew: true });
    history.replaceState(null, '', adminHash('products'));
    setRoute({ section: 'products' });
  }, [canEdit, loading, section, route.action, catalogue.categories]);

  const openEnquiries = useCallback(() => go('enquiries'), [go]);
  const alerts = useEnquiryAlerts(enquiryState, openEnquiries);

  const current = ALL_ITEMS.find((i) => i.id === section)!;
  const newCount = enquiryState.newCount;

  // "(3) Enquiries · Admin": the new-enquiry count shows on the browser tab too.
  useEffect(() => {
    document.title = `${newCount > 0 ? `(${newCount}) ` : ''}${current.label} · Admin · ${company.name}`;
  }, [current.label, newCount]);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [editing, section]);

  // ── Not signed in / no access: centred page without the dashboard chrome ──
  if (!canEdit) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-navy-50 via-white to-accent-50 px-4 py-10">
        {status.kind === 'checking' && <Loader2 className="h-6 w-6 animate-spin text-navy-400" />}
        {status.kind === 'signed-out' && <LoginForm onSignIn={signIn} />}
        {status.kind === 'not-admin' && (
          <div className="max-w-md rounded-2xl border border-amber-200 bg-amber-50 p-6 text-amber-900">
            <ShieldAlert className="h-6 w-6" />
            <h2 className="mt-2 font-display text-lg font-bold">No edit access</h2>
            <p className="mt-1 text-sm">
              {status.email} is signed in but isn't an admin. Add the user's id to the
              <code className="mx-1 rounded bg-amber-100 px-1">admin_users</code>table in Supabase.
            </p>
            <button type="button" onClick={() => void signOut()} className={`${btn.secondary} mt-4`}>
              <LogOut className="h-4 w-4" />
              Sign out
            </button>
          </div>
        )}
      </div>
    );
  }

  const sidebar = (
    <Sidebar
      section={section}
      go={(s) => go(s)}
      newEnquiries={enquiryState.newCount}
      status={status}
      mode={mode}
      onSignOut={() => void signOut()}
    />
  );

  return (
    <div className="min-h-screen bg-navy-50/60">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Admin menu">
          <div className="absolute inset-0 bg-navy-950/60 backdrop-blur-sm" onClick={() => setMenuOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-72 max-w-[85vw] shadow-2xl">
            {sidebar}
            <button
              type="button"
              onClick={() => setMenuOpen(false)}
              className="absolute right-3 top-5 rounded-lg p-1.5 text-navy-300 hover:bg-white/10 hover:text-white"
              aria-label="Close menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      <div className="lg:pl-64">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-navy-100 bg-white/90 pt-[env(safe-area-inset-top,0px)] backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-3 sm:px-6 lg:px-8">
            <button type="button" onClick={() => setMenuOpen(true)} className={`${btn.icon} lg:hidden`} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="truncate font-display text-lg font-bold text-navy-900">
                {editing ? (editing.isNew ? 'New product' : `Edit · ${editing.product.name}`) : current.label}
              </h1>
              <p className="hidden truncate text-xs text-navy-500 sm:block">{editing ? 'Products' : current.description}</p>
            </div>
            {section !== 'products' && !editing && (
              <button type="button" className={`${btn.primary} hidden sm:inline-flex`} onClick={() => go('products', 'new')}>
                <Package className="h-4 w-4" />
                Add product
              </button>
            )}
            <AlertControls alerts={alerts} />
          </div>
        </header>

        <main className="px-4 py-6 sm:px-6 lg:px-8">
          {mode === 'local' && !editing && section === 'dashboard' && (
            <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center">
              <HardDrive className="h-5 w-5 shrink-0" />
              <p className="flex-1">
                <strong>Local mode:</strong> edits are saved in this browser only and aren't visible to other visitors. Connect Supabase
                (see <code className="rounded bg-amber-100 px-1">.env.example</code>) to publish changes.
              </p>
              <div className="flex gap-2">
                <button type="button" className={btn.secondary} onClick={() => exportCatalogue(catalogue)}>
                  <Download className="h-4 w-4" />
                  Export JSON
                </button>
                {hasLocalEdits() && (
                  <ConfirmButton
                    label="Reset"
                    confirmLabel="Discard local edits?"
                    className={btn.secondary}
                    icon={<RotateCcw className="h-4 w-4" />}
                    onConfirm={() => {
                      resetLocalCatalogue();
                      void refresh();
                    }}
                  />
                )}
              </div>
            </div>
          )}

          {error && <p className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

          {editing ? (
            <ProductEditor
              key={editing.product.id}
              initial={editing.product}
              isNew={editing.isNew}
              onClose={() => setEditing(null)}
              onDuplicate={(copy) => setEditing({ product: copy, isNew: true })}
            />
          ) : section === 'enquiries' ? (
            <EnquiriesTab state={enquiryState} onEditProduct={editProduct} />
          ) : loading ? (
            <div className="flex justify-center py-20">
              <Loader2 className="h-6 w-6 animate-spin text-navy-400" />
            </div>
          ) : section === 'dashboard' ? (
            <Dashboard enquiryState={enquiryState} go={go} onEditProduct={editProduct} />
          ) : section === 'products' ? (
            <ProductList onEdit={editProduct} onCreate={() => setEditing({ product: blankProduct(catalogue.categories[0]?.id), isNew: true })} />
          ) : section === 'import' ? (
            <ImportExport />
          ) : section === 'images' ? (
            <ImagesTab onEdit={editProduct} />
          ) : (
            <TaxonomyManager
              key={`${section}-${route.action ?? ''}`}
              kind={section === 'categories' ? 'category' : section === 'brands' ? 'brand' : 'family'}
              startWithNew={route.action === 'new'}
            />
          )}
        </main>
      </div>

      <AlertToasts alerts={alerts} onOpen={openEnquiries} />
    </div>
  );
}
