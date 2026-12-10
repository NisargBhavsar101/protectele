/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Supabase project URL. When unset, the catalogue runs in local (browser-only) mode. */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase anon (public) key. Safe to expose; access is enforced by RLS policies. */
  readonly VITE_SUPABASE_ANON_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
