import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { newId } from '@/catalogue/normalize';
import type { EnquiryItem, EnquiryItemKind } from './items';

export type { EnquiryItem } from './items';

// Customer enquiries submitted from the website.
// Supabase: written only through the submit_enquiry() function (validated and
// rate limited); readable and editable by catalogue admins only.
// Local mode: kept in this browser's storage — useful for trying the admin,
// but visitors' enquiries never reach you, so connect Supabase before launch.

export type EnquiryStatus = 'new' | 'in_progress' | 'quoted' | 'won' | 'closed' | 'spam';
export type ContactMethod = 'Phone' | 'WhatsApp' | 'Email';

export const ENQUIRY_STATUSES: { id: EnquiryStatus; label: string; tone: string }[] = [
  { id: 'new', label: 'New', tone: 'bg-accent-50 text-accent-700 ring-accent-200' },
  { id: 'in_progress', label: 'In progress', tone: 'bg-amber-50 text-amber-800 ring-amber-200' },
  { id: 'quoted', label: 'Quoted', tone: 'bg-violet-50 text-violet-700 ring-violet-200' },
  { id: 'won', label: 'Won', tone: 'bg-green-50 text-green-700 ring-green-200' },
  { id: 'closed', label: 'Closed', tone: 'bg-navy-100 text-navy-600 ring-navy-200' },
  { id: 'spam', label: 'Spam', tone: 'bg-red-50 text-red-700 ring-red-200' },
];

export const statusLabel = (s: EnquiryStatus) => ENQUIRY_STATUSES.find((x) => x.id === s)?.label ?? s;

/** Where the enquiry came from: the website form, or WhatsApp (a copy is saved when the visitor sends it there). */
export const sourceLabel = (s: string) => (s === 'whatsapp' ? 'WhatsApp' : s === 'website' ? 'Website form' : s);

export interface EnquiryInput {
  fullName: string;
  companyName: string;
  phone: string;
  email: string;
  product: string;
  productId: string | null;
  quantity: string;
  message: string;
  contactMethod: ContactMethod;
  source: string;
  /** Products, models and brands asked about, with their details at the time. Empty for a general enquiry. */
  items: EnquiryItem[];
}

/** State of an automatic notification to the shop (Supabase only; null when none was queued). */
export type NotificationStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';
export type NotificationChannel = 'email' | 'whatsapp';

export interface ChannelNotification {
  status: NotificationStatus;
  attempts: number;
  lastError: string;
  sentAt: string | null;
  nextAttemptAt: string;
}

export interface Enquiry extends EnquiryInput {
  id: string;
  status: EnquiryStatus;
  adminNotes: string;
  createdAt: string;
  updatedAt: string;
  /** Email to the shop's inbox (old design; automatic email is switched off). */
  notification?: ChannelNotification | null;
  /** WhatsApp message to the shop's phone. */
  whatsappNotification?: ChannelNotification | null;
}

/** What changed, when known: lets the admin show a new enquiry before the list reloads. */
export type EnquiryChange = { type: 'insert'; enquiry: Enquiry } | { type: 'other' };

/** What the enquiry is about, for list rows: first item and a count of the rest. */
export function enquirySubject(e: Enquiry): string {
  if (e.items.length === 0) return e.product || 'General enquiry';
  const first = e.items[0].label;
  return e.items.length > 1 ? `${first} +${e.items.length - 1} more` : first;
}

export interface EnquiryRepository {
  readonly live: boolean;
  submit(input: EnquiryInput): Promise<void>;
  list(): Promise<Enquiry[]>;
  update(id: string, patch: Partial<Pick<Enquiry, 'status' | 'adminNotes'>>): Promise<void>;
  updateMany(ids: string[], patch: Partial<Pick<Enquiry, 'status'>>): Promise<void>;
  remove(ids: string[]): Promise<void>;
  /** Send the shop's WhatsApp notification again if it failed or never went out. Supabase only. */
  retryEmail(id: string): Promise<void>;
  /** Called on new or changed enquiries. Returns an unsubscribe function. */
  subscribe(onChange: (change: EnquiryChange) => void): () => void;
}

export class EnquiryError extends Error {}

// ── Supabase ────────────────────────────────────────────────────────────────

interface EnquiryRow {
  id: string; full_name: string; company_name: string; phone: string; email: string; product: string;
  product_id: string | null; quantity: string; message: string; contact_method: ContactMethod; source: string;
  status: EnquiryStatus; admin_notes: string; created_at: string; updated_at: string;
  /** Missing before migration 20261211000000_enquiry_items.sql. */
  items?: ItemRow[] | null;
  /** Embedded from enquiry_notifications (migrations 20261221000000 + 20261222000000). */
  enquiry_notifications?: NotificationRow[] | null;
}

interface NotificationRow {
  channel: string; status: NotificationStatus; attempts: number; last_error: string; sent_at: string | null; next_attempt_at: string;
}

const channelFromRows = (rows: NotificationRow[] | null | undefined, channel: NotificationChannel): ChannelNotification | null => {
  const r = rows?.find((n) => n.channel === channel);
  return r ? { status: r.status, attempts: r.attempts, lastError: r.last_error, sentAt: r.sent_at, nextAttemptAt: r.next_attempt_at } : null;
};

interface ItemRow {
  kind?: EnquiryItemKind; product_id?: string; variant_id?: string; brand_id?: string; label?: string;
  product_name?: string; brand_name?: string; category_name?: string; family_name?: string;
  model_number?: string; configuration?: string; specs?: string[]; quantity?: string;
}

const itemFromRow = (r: ItemRow): EnquiryItem => ({
  kind: r.kind ?? 'product', productId: r.product_id ?? null, variantId: r.variant_id ?? null, brandId: r.brand_id ?? null,
  label: r.label ?? '', productName: r.product_name ?? '', brandName: r.brand_name ?? '', categoryName: r.category_name ?? '',
  familyName: r.family_name ?? '', modelNumber: r.model_number ?? '', configuration: r.configuration ?? '',
  specs: Array.isArray(r.specs) ? r.specs : [], quantity: r.quantity ?? '',
});

const itemToRow = (i: EnquiryItem): ItemRow => ({
  kind: i.kind, product_id: i.productId ?? undefined, variant_id: i.variantId ?? undefined, brand_id: i.brandId ?? undefined,
  label: i.label, product_name: i.productName, brand_name: i.brandName, category_name: i.categoryName,
  family_name: i.familyName, model_number: i.modelNumber, configuration: i.configuration, specs: i.specs, quantity: i.quantity,
});

const fromRow = (r: EnquiryRow): Enquiry => ({
  id: r.id, fullName: r.full_name, companyName: r.company_name, phone: r.phone, email: r.email,
  product: r.product, productId: r.product_id, quantity: r.quantity, message: r.message,
  contactMethod: r.contact_method, source: r.source, status: r.status, adminNotes: r.admin_notes,
  createdAt: r.created_at, updatedAt: r.updated_at, items: Array.isArray(r.items) ? r.items.map(itemFromRow) : [],
  notification: channelFromRows(r.enquiry_notifications, 'email'),
  whatsappNotification: channelFromRows(r.enquiry_notifications, 'whatsapp'),
});

function friendly(err: { message?: string; hint?: string; code?: string }, action: string): EnquiryError {
  if (err.hint === 'enquiry_rate_limited') return new EnquiryError(err.message ?? 'Please wait a few minutes.');
  if (err.code === '23514') return new EnquiryError('Some details look invalid. Please check the form and try again.');
  if (err.code === '42501') return new EnquiryError('You do not have permission to manage enquiries.');
  return new EnquiryError(`Could not ${action}. ${err.message ?? ''}`.trim());
}

class SupabaseEnquiries implements EnquiryRepository {
  readonly live = true;
  constructor(private readonly db: SupabaseClient) {}

  async submit(i: EnquiryInput) {
    const { error } = await this.db.rpc('submit_enquiry', {
      payload: {
        full_name: i.fullName, company_name: i.companyName, phone: i.phone, email: i.email, product: i.product,
        product_id: i.productId, quantity: i.quantity, message: i.message, contact_method: i.contactMethod,
        source: i.source, items: i.items.map(itemToRow),
      },
    });
    if (error) throw friendly(error, 'send your enquiry');
  }

  /** False once we learn the notifications migration isn't applied, so the list still loads. */
  private withEmail = true;

  async list() {
    const query = (select: string) => this.db.from('enquiries').select(select).order('created_at', { ascending: false }).limit(2000);
    let { data, error } = this.withEmail
      ? await query('*, enquiry_notifications(channel, status, attempts, last_error, sent_at, next_attempt_at)')
      : await query('*');
    if (error && this.withEmail && (error.code === 'PGRST200' || error.code === '42P01' || error.code === '42501')) {
      this.withEmail = false;
      ({ data, error } = await query('*'));
    }
    if (error) throw friendly(error, 'load enquiries');
    return (data as unknown as EnquiryRow[]).map(fromRow);
  }

  async retryEmail(id: string) {
    const { error } = await this.db.rpc('retry_enquiry_notification', { p_enquiry_id: id });
    if (error) throw friendly(error, 'resend the notification');
  }

  async update(id: string, patch: Partial<Pick<Enquiry, 'status' | 'adminNotes'>>) {
    const row: Partial<EnquiryRow> = {};
    if (patch.status) row.status = patch.status;
    if (patch.adminNotes !== undefined) row.admin_notes = patch.adminNotes;
    const { error } = await this.db.from('enquiries').update(row).eq('id', id);
    if (error) throw friendly(error, 'update the enquiry');
  }

  async updateMany(ids: string[], patch: Partial<Pick<Enquiry, 'status'>>) {
    const { error } = await this.db.from('enquiries').update({ status: patch.status }).in('id', ids);
    if (error) throw friendly(error, 'update the enquiries');
  }

  async remove(ids: string[]) {
    const { error } = await this.db.from('enquiries').delete().in('id', ids);
    if (error) throw friendly(error, 'delete the enquiries');
  }

  subscribe(onChange: (change: EnquiryChange) => void) {
    const channel = this.db
      .channel(`enquiries-${newId()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'enquiries' }, (payload) => {
        const row = payload.new as EnquiryRow | undefined;
        onChange(payload.eventType === 'INSERT' && row?.id ? { type: 'insert', enquiry: fromRow(row) } : { type: 'other' });
      })
      // Email status changes (sent / failed) for the badge in the enquiry details.
      .on('postgres_changes', { event: '*', schema: 'public', table: 'enquiry_notifications' }, () => onChange({ type: 'other' }))
      .subscribe((status) => {
        // (Re)connected: catch up on anything that arrived while the socket was down.
        if (status === 'SUBSCRIBED') onChange({ type: 'other' });
      });
    return () => void this.db.removeChannel(channel);
  }
}

// ── Local (this browser only) ───────────────────────────────────────────────

const LOCAL_KEY = 'protect-electricals.enquiries.v1';

class LocalEnquiries implements EnquiryRepository {
  readonly live = false;

  private read(): Enquiry[] {
    try {
      const list = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]') as Enquiry[];
      return Array.isArray(list) ? list.map((e) => ({ ...e, items: Array.isArray(e.items) ? e.items : [] })) : [];
    } catch {
      return [];
    }
  }

  private write(list: Enquiry[]) {
    try {
      localStorage.setItem(LOCAL_KEY, JSON.stringify(list));
    } catch {
      throw new EnquiryError('Browser storage is full or disabled.');
    }
  }

  async submit(i: EnquiryInput) {
    const now = new Date().toISOString();
    this.write([{ ...i, id: newId(), status: 'new', adminNotes: '', createdAt: now, updatedAt: now }, ...this.read()]);
  }

  async list() {
    return this.read().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  async update(id: string, patch: Partial<Pick<Enquiry, 'status' | 'adminNotes'>>) {
    const now = new Date().toISOString();
    this.write(this.read().map((e) => (e.id === id ? { ...e, ...patch, updatedAt: now } : e)));
  }

  async updateMany(ids: string[], patch: Partial<Pick<Enquiry, 'status'>>) {
    const set = new Set(ids);
    const now = new Date().toISOString();
    this.write(this.read().map((e) => (set.has(e.id) ? { ...e, ...patch, updatedAt: now } : e)));
  }

  async remove(ids: string[]) {
    const set = new Set(ids);
    this.write(this.read().filter((e) => !set.has(e.id)));
  }

  async retryEmail() {
    throw new EnquiryError('WhatsApp notifications need Supabase.');
  }

  subscribe(onChange: (change: EnquiryChange) => void) {
    // Enquiries sent from another tab of this browser.
    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCAL_KEY) onChange({ type: 'other' });
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }
}

export const enquiries: EnquiryRepository = supabase ? new SupabaseEnquiries(supabase) : new LocalEnquiries();
