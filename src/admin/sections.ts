// Admin sections and their URLs: #/admin/<section>[/new]

export type AdminSection =
  | 'dashboard'
  | 'products'
  | 'enquiries'
  | 'images'
  | 'categories'
  | 'brands'
  | 'families'
  | 'import';

const SECTIONS: AdminSection[] = ['dashboard', 'products', 'enquiries', 'images', 'categories', 'brands', 'families', 'import'];

export function parseAdminHash(hash: string): { section: AdminSection; action?: 'new' } {
  const [, section, action] = hash.replace(/^#\/?/, '').split('/');
  return {
    section: SECTIONS.includes(section as AdminSection) ? (section as AdminSection) : 'dashboard',
    action: action === 'new' ? 'new' : undefined,
  };
}

export const adminHash = (section: AdminSection, action?: 'new') =>
  `#/admin${section === 'dashboard' ? '' : `/${section}`}${action ? `/${action}` : ''}`;
