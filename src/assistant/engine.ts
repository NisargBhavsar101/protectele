// Protect AI Assistant — catalogue retrieval engine.
//
// Every fact in a reply (product names, brands, categories, model numbers,
// specifications, printed prices) is read from the live catalogue passed in.
// The reply templates contain no product facts of their own, so the assistant
// cannot claim availability, a specification, a price or a model number that
// the database does not hold. When the catalogue has no answer, the reply says
// so and points the customer to the enquiry form.
//
// Pure module (relative imports only, no React) so it can be unit-tested.

import type { Product, ProductVariant, Specification } from '../catalogue/types';
import type { CatalogueIndex } from '../catalogue/selectors';
import { variantConfig, variantTitle } from '../catalogue/options';
import { normalizeKey } from '../catalogue/normalize';
import { company } from '../config/company';

// ── Public types ────────────────────────────────────────────────────────────

export interface AssistantData {
  /** Published products only. */
  products: Product[];
  index: CatalogueIndex;
}

export interface ProductHit {
  productId: string;
  /** Active variants that satisfy the requested specs (empty = product-level match). */
  variantIds: string[];
  /** Why it was suggested, built from catalogue text (an application, matched options …). */
  reason: string;
}

export interface SpecRow {
  label: string;
  value: string;
}

export type Block =
  | { type: 'text'; text: string }
  | { type: 'products'; items: ProductHit[]; more: number }
  | { type: 'categories'; title: string; items: { categoryId: string; count: number }[] }
  | { type: 'brands'; items: { brandId: string; count: number }[] }
  | { type: 'specs'; productId: string; variantId: string | null; title: string; rows: SpecRow[] }
  | { type: 'prices'; rows: { productId: string; variantId: string | null; label: string; value: string }[] }
  | { type: 'notice'; tone: 'info' | 'warn'; text: string }
  | { type: 'contact' };

export type ActionTarget =
  | { kind: 'brand'; brandId: string }
  | { kind: 'product'; productId: string }
  | { kind: 'model'; productId: string; variantId: string };

export type Action =
  | { kind: 'enquiry'; label: string; targets: ActionTarget[] }
  | { kind: 'browse'; label: string }
  | { kind: 'whatsapp'; label: string; message: string }
  | { kind: 'call'; label: string };

export interface Reply {
  blocks: Block[];
  actions: Action[];
  followUps: string[];
  /** Products this reply was about — lets follow-ups like "price?" or "M18?" refer back. */
  context: ContextItem[];
}

export interface ContextItem {
  productId: string;
  variantIds: string[];
}

export interface Context {
  items: ContextItem[];
}

// ── Text processing ─────────────────────────────────────────────────────────

const UNITS: Record<string, string> = {
  a: 'amp', amp: 'amp', amps: 'amp', ampere: 'amp', amperes: 'amp',
  v: 'v', volt: 'v', volts: 'v', vdc: 'v dc', vac: 'v ac',
  w: 'w', watt: 'w', watts: 'w',
  mm: 'mm', k: 'k', kohm: 'k', ohm: 'ohm', ohms: 'ohm',
};

const STOPWORDS = new Set(
  (
    'a an the i im i\'m we me my our us you your u it its this that these those there here is are am was were be been ' +
    'do does did have has had having can could would should will shall may might must need needs needed want wants ' +
    'wanted looking look searching search find show list give get tell send share please pls plz kindly help ' +
    'some any all which what whats what\'s who where when how why whether if than then also just only very really ' +
    'for of to in on at by from with without into onto about as or and but not nor so too ' +
    'hi hello hey hii namaste dear sir madam team thanks thank ok okay yes ' +
    'product item thing something anything one ones kind type sort piece pieces unit nos qty quantity ' +
    'suitable recommend recommended recommendation suggest suggestion best good better right correct proper ' +
    'require required requirement requirements application applications use used using usage purpose ' +
    'available availability avail stock stocks instock in-stock have do you sell selling supply supplier deal dealer ' +
    'price prices pricing cost costs rate rates quote quotation mrp rs inr rupee rupees ' +
    'spec specs specification specifications detail details datasheet data sheet info information feature features ' +
    'model models number numbers part code variant variants option options version versions range ' +
    'x per like such etc ie eg new old how much many every full entire complete part parts component components'
  ).split(/\s+/)
);

/** Words that describe a measurable or selectable spec. Unmet ones are reported explicitly. */
const SPEC_WORDS = new Set([
  'npn', 'pnp', 'no', 'nc', 'flush', 'nonflush', 'ac', 'dc', 'amp', 'v', 'w', 'mm', 'k', 'ohm',
  'pole', 'pin', 'straight', 'angled', 'wire', 'guard', 'analog', 'analogue', 'digital', 'nema',
]);

function stem(word: string): string {
  if (/\d/.test(word) || word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (/(ches|shes|xes|sses)$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us')) return word.slice(0, -1);
  return word;
}

/** Lower-case word tokens; "16A" → 16 amp, "24VDC" → 24 v dc, plurals stemmed. */
export function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/[×*]/g, ' x ')
    // "Non-metal", "non flush" → one word, so "metal" never matches "non-metal".
    .replace(/\bnon[\s-]+(?=[a-z])/g, 'non')
    .split(/[^a-z0-9.]+/)
    .map((t) => t.replace(/^\.+|\.+$/g, ''))
    .filter(Boolean);
  const out: string[] = [];
  for (const t of raw) {
    const m = /^(\d+(?:\.\d+)?)([a-z]+)$/.exec(t);
    if (m && UNITS[m[2]]) {
      out.push(m[1], ...UNITS[m[2]].split(' '));
      continue;
    }
    const prev = out[out.length - 1];
    if (UNITS[t] && prev && /^\d/.test(prev)) {
      out.push(...UNITS[t].split(' '));
      continue;
    }
    out.push(t === 'amps' || t === 'amp' || t === 'ampere' ? 'amp' : stem(t));
  }
  return out;
}

const hasDigit = (t: string) => /\d/.test(t);
const isCode = (t: string) => /[a-z]/.test(t) && /\d/.test(t) && t.length >= 3;
const isSpecTerm = (t: string) => hasDigit(t) || SPEC_WORDS.has(t) || /^ip\d/.test(t);

// ── Synonyms and application hints ──────────────────────────────────────────
// Synonyms rewrite the customer's words into catalogue vocabulary.
// Hints map an application to the kind of product that serves it. Hints only
// re-rank products that are actually in the database; they never add any.

const SYNONYMS: [RegExp, string][] = [
  [/\b(power supply|power supplies|psu|smps unit|dc supply|dc power supply)\b/g, 'smps'],
  [/\bssr\b/g, 'ssr solid state relay'],
  [/\bpots?\b/g, 'potentiometer'],
  [/\bmicro-?switch(es)?\b/g, 'micro switch'],
  [/\blimit-switch(es)?\b/g, 'limit switch'],
  [/\b(prox|proxy)\b/g, 'proximity'],
  [/\b(stack lights?|signal towers?|tower lamps?|signal lamps?|beacon)\b/g, 'tower light'],
  [/\b(e-?stop|emergency stop|emergency switch)\b/g, 'emergency stop pull cord'],
  [/\b(belt sway|belt-sway|belt misalignment|belt drift)\b/g, 'beltsway'],
  [/\b(cooling fan|exhaust fan|panel cooling)\b/g, 'panel fan cooling'],
  [/\b(zip ties?|nylon ties?|cable straps?)\b/g, 'cable tie'],
  [/\b(crimp(ing)? lugs?|terminal lugs?|cable terminals?)\b/g, 'cable lug'],
  [/\bsleeves?\b/g, 'sleeving'],
  [/\b(dolphin)\b/g, 'dolphin automation da'],
  [/\b(water ?proof|weather ?proof|dust ?proof|outdoor)\b/g, 'ip67 outdoor'],
  [/\b(flame ?proof|explosion ?proof|hazardous)\b/g, 'flame proof hazardous'],
];

interface Hint {
  pattern: RegExp;
  terms: string[];
  label: string;
}

const HINTS: Hint[] = [
  { pattern: /(?<!non[\s-]?)\bmetal|\b(steel|iron|alumin\w*|ferrous)\b/, terms: ['inductive'], label: 'metal detection' },
  { pattern: /\b(plastic|liquid|level|powder|grain|granule|glass|wood|paper|non[- ]?metal|water level|tank)\b/, terms: ['capacitive', 'level'], label: 'non-metal / level detection' },
  { pattern: /\b(beam|reflect|transparent|long distance|long range|counting objects|light curtain|through beam)\b/, terms: ['photoelectric'], label: 'detection with a light beam' },
  { pattern: /\b(detect|detection|sense|sensing|presence|non[- ]?contact)\b/, terms: ['sensor', 'detection'], label: 'detection' },
  { pattern: /\b(end of travel|travel limit|position|stopper|overtravel|crane|hoist)\b/, terms: ['limit', 'position', 'travel'], label: 'position / travel limit' },
  { pattern: /\bconveyor\b/, terms: ['conveyor', 'pull', 'beltsway'], label: 'conveyor safety' },
  { pattern: /\b(press|presses|stroke)\b/, terms: ['stroke', 'press'], label: 'press machines' },
  { pattern: /\b(rpm|rotation|revolution|spindle|winding)\b/, terms: ['revolution', 'rotating'], label: 'revolution counting' },
  { pattern: /\b(count|counting|counter|production count)\b/, terms: ['counter', 'counting'], label: 'counting' },
  { pattern: /\b(length|meter|metre|fabric|cable length|measure|measuring)\b/, terms: ['measuring', 'measurement', 'length'], label: 'length measurement' },
  { pattern: /\b(heater|heating|temperature|furnace|oven)\b/, terms: ['ssr', 'heater', 'temperature'], label: 'heater / temperature control' },
  { pattern: /\b(24 ?v|12 ?v|dc power|control voltage|plc supply)\b/, terms: ['smps'], label: 'DC power for controls' },
  { pattern: /\b(cooling|ventilation|heat|hot panel|airflow)\b/, terms: ['fan', 'cooling', 'ventilation'], label: 'panel cooling' },
  { pattern: /\b(status|alarm|indication|indicator|warning light|signal)\b/, terms: ['tower', 'light', 'status', 'indication'], label: 'status indication' },
  { pattern: /\b(welding|workshop|machine tool)\b/, terms: ['welding', 'distribution', 'workshop'], label: 'welding / workshop power' },
  { pattern: /\b(junction|joint|wiring connection)\b/, terms: ['junction'], label: 'cable junctions' },
  { pattern: /\b(power outlet|power point|socket outlet|plug in|portable)\b/, terms: ['plug', 'socket', 'connector'], label: 'power connections' },
  { pattern: /\b(feedback|angle|servo|setpoint|speed setting|speed control)\b/, terms: ['potentiometer', 'feedback', 'setting'], label: 'position feedback / setpoint' },
  { pattern: /\b(terminate|termination|crimp)\b/, terms: ['lug', 'termination'], label: 'cable termination' },
  { pattern: /\b(bundle|bundling|cable management|wire management|routing)\b/, terms: ['tie', 'mount', 'bundling', 'routing'], label: 'cable management' },
  { pattern: /\b(insulat|harness)\w*/, terms: ['sleeving', 'insulation'], label: 'insulation' },
  { pattern: /\b(hands[- ]?free|pedal|foot)\b/, terms: ['foot'], label: 'hands-free operation' },
  { pattern: /\b(selector|changeover|mode selection|multi[- ]?position)\b/, terms: ['rotary', 'changeover', 'selection'], label: 'selection / changeover' },
];

// ── Catalogue index for search ──────────────────────────────────────────────

interface Field {
  tokens: Set<string>;
  compact: string;
  weight: number;
  /** Original text, used for "why it matched". */
  text: string;
  kind: 'name' | 'brand' | 'category' | 'family' | 'application' | 'spec' | 'description' | 'option';
}

interface VariantDoc {
  variant: ProductVariant;
  tokens: Set<string>;
  compact: string;
  modelKey: string;
}

interface Doc {
  product: Product;
  fields: Field[];
  variants: VariantDoc[];
}

const field = (text: string, weight: number, kind: Field['kind']): Field => ({
  tokens: new Set(tokenize(text)),
  compact: normalizeKey(text),
  weight,
  text,
  kind,
});

const specText = (s: Specification) => `${s.label} ${s.value} ${s.unit}`.trim();

const docCache = new WeakMap<Product[], Doc[]>();

function buildDocs({ products, index }: AssistantData): Doc[] {
  const cached = docCache.get(products);
  if (cached) return cached;
  const docs = products.map((p): Doc => {
    const brand = p.brandId ? index.brandById.get(p.brandId) : undefined;
    const category = index.categoryById.get(p.categoryId);
    const family = p.familyId ? index.familyById.get(p.familyId) : undefined;
    const fields: Field[] = [
      field(p.name, 6, 'name'),
      ...(brand ? [field(`${brand.name} ${brand.slug.replace(/-/g, ' ')}`, 5, 'brand')] : []),
      // Category descriptions list sibling product types, so only the name is indexed.
      ...(category ? [field(category.name, 5, 'category')] : []),
      ...(family ? [field(family.name, 4, 'family')] : []),
      ...p.applications.map((a) => field(a, 3.5, 'application')),
      ...p.specifications.map((s) => field(specText(s), 2, 'spec')),
      ...p.options.map((o) => field(o.name, 1.5, 'option')),
      field(`${p.shortDescription} ${p.description}`, 1.5, 'description'),
    ];
    const variants = p.variants
      .filter((v) => v.isActive)
      .map((v): VariantDoc => {
        const text = [
          v.modelNumber,
          v.name,
          ...variantConfig(p, v).map((c) => c.value.label),
          ...v.specifications.map(specText),
        ].join(' ');
        return { variant: v, tokens: new Set(tokenize(text)), compact: normalizeKey(text), modelKey: normalizeKey(v.modelNumber) };
      });
    return { product: p, fields, variants };
  });
  docCache.set(products, docs);
  return docs;
}

/**
 * Word forms of the same word ("detect" ~ "detection", "count" ~ "counting").
 * Only real inflections count, so "contactor" never matches "contact".
 */
const INFLECTION = /^(e|s|es|ed|er|ers|ing|ion|ions|ation|ive|al|ally|ly|ic|y)$/;
const sameWord = (a: string, b: string) => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  return short.length >= 4 && long.startsWith(short) && INFLECTION.test(long.slice(short.length));
};

/** 1 = exact word, <1 = word-form/compact match, 0 = no match. */
function matchQuality(term: string, tokens: Set<string>, compact: string): number {
  if (tokens.has(term)) return 1;
  if (term.length <= 2 || /^\d+(\.\d+)?$/.test(term)) return 0;
  if (isCode(term) && compact.includes(term)) return 1;
  if (term.length >= 4) {
    for (const t of tokens) {
      if (sameWord(term, t)) return 0.8;
    }
  }
  return 0;
}

// ── Query analysis ──────────────────────────────────────────────────────────

interface Intents {
  greeting: boolean;
  thanks: boolean;
  contact: boolean;
  overview: boolean;
  brands: boolean;
  price: boolean;
  specs: boolean;
  availability: boolean;
  logistics: boolean;
  enquiry: boolean;
  listAll: boolean;
}

function detectIntents(q: string): Intents {
  return {
    greeting: /^\s*(hi+|hello|hey|namaste|good (morning|afternoon|evening)|hola)\b[\s!.,]*$/.test(q),
    thanks: /^\s*(thanks?|thank you|thx|ok(ay)?|great|perfect|bye|goodbye)\b[\s!.,a-z]*$/.test(q) && q.length < 40,
    contact: /\b(contact|call|phone|mobile|whats ?app|email|e-mail|address|location|located|where are you|shop|visit|timing|hours|open|directions?|reach you)\b/.test(q),
    overview: /\b(what (do|can) you (sell|offer|supply|have|deal)|what products|which products|product range|your range|categories|catalogue|catalog|all products|everything)\b/.test(q),
    brands: /\b(which|what|list|your|all)\b.*\bbrands?\b|\bbrands? (do|you)\b|\bauthori[sz]ed\b|\bdealership\b/.test(q),
    price: /\b(price|prices|pricing|cost|costs|rate|rates|mrp|m\.r\.p|how much|rs\.?|inr|₹|rupee|cheap|discount|quotation|quote)\b|₹/.test(q),
    specs: /\b(spec|specs|specification|specifications|rating|ratings|dimension|dimensions|size|sizes|details|datasheet|data sheet|technical)\b/.test(q),
    availability: /\b(available|availability|in stock|stock|do you have|do you sell|do you keep|can i get|have you got)\b/.test(q),
    logistics: /\b(deliver|delivery|shipping|ship|dispatch|lead time|warranty|guarantee|moq|minimum order|payment|credit|gst|invoice|return)\b/.test(q),
    enquiry: /\b(enquir|inquir|send (an )?enquiry|place (an )?order|order now|buy|purchase|bulk)\w*/.test(q),
    listAll: /\b(show|list|see|view) (me )?(all|every|the full|full)\b/.test(q),
  };
}

/** Keep "no" as a contact type only when it clearly means one (NO/NC, 1 NO + 1 NC …). */
function keepNo(original: string, lower: string): boolean {
  return /\bNO\b/.test(original) || /\bnc\b/.test(lower) || /\d\s*no\b|\bno\s*\+|\bn\.o\.?\b|normally open/.test(lower);
}

function applySynonyms(q: string): string {
  let out = q.replace(/normally open/g, 'no').replace(/normally closed/g, 'nc');
  for (const [re, rep] of SYNONYMS) out = out.replace(re, ` ${rep} `);
  return out;
}

// ── Search ──────────────────────────────────────────────────────────────────

interface Scored {
  doc: Doc;
  score: number;
  coverage: number;
  matchedTerms: Set<string>;
  /** Terms matched in the product's name, brand, family, category, application or a real model. */
  strongTerms: Set<string>;
  variantIds: string[];
  /** Spec terms this product doesn't list at all. */
  unmet: string[];
  /** Spec terms each listed on some model, but no single model has them all together. */
  combo: string[];
  reason: string;
}

const nonSpecTerms = (terms: string[]) => terms.filter((t) => !isSpecTerm(t));
const nonSpecHits = (s: Scored, terms: string[]) => nonSpecTerms(terms).filter((t) => s.matchedTerms.has(t)).length;
const strongHits = (s: Scored, terms: string[]) => nonSpecTerms(terms).filter((t) => s.strongTerms.has(t)).length;
const penalty = (s: Scored) => s.unmet.length + (s.combo.length ? 0.5 : 0);

/** Fields that say what the product IS (not just mention a related word). */
const STRONG_FIELDS = new Set<Field['kind']>(['name', 'brand', 'family', 'application']);

/** Customer words → catalogue words, from the application hints (e.g. "rpm" → revolution). */
export type TermHints = Map<string, string[]>;

function scoreDoc(doc: Doc, terms: string[], hintTerms: string[], termHints: TermHints): Scored {
  let score = 0;
  const matched = new Set<string>();
  const strong = new Set<string>();
  const variantConstraints: { term: string; ids: Set<string> }[] = [];
  const reasonBits: string[] = [];

  for (const term of terms) {
    let best = 0;
    let bestField: Field | null = null;
    for (const f of doc.fields) {
      const q = matchQuality(term, f.tokens, f.compact) * f.weight;
      if (q > best) {
        best = q;
        bestField = f;
      }
    }
    const vIds = new Set(
      doc.variants
        .filter((v) => (v.modelKey && v.modelKey === term) || matchQuality(term, v.tokens, v.compact) > 0)
        .map((v) => v.variant.id)
    );
    // Spec words constrain the model list even when the product text also mentions them
    // (e.g. a description listing "M12, M18, M30" — only real variants count).
    if (vIds.size > 0 && (isSpecTerm(term) || best === 0)) {
      variantConstraints.push({ term, ids: vIds });
      best = Math.max(best, 4);
      strong.add(term);
    }
    // An application word the catalogue phrases differently ("rpm" → revolution counting).
    let hinted = false;
    if (best === 0) {
      hinted = true;
      for (const h of termHints.get(term) ?? []) {
        for (const f of doc.fields) {
          if (!STRONG_FIELDS.has(f.kind)) continue;
          const q = matchQuality(h, f.tokens, f.compact);
          if (q > 0 && q * 2.5 > best) {
            best = q * 2.5;
            bestField = f;
          }
        }
      }
    }
    if (best > 0) {
      matched.add(term);
      score += best;
      // Words the product really states rank above words only inferred via hints.
      if (bestField && STRONG_FIELDS.has(bestField.kind) && !hinted) strong.add(term);
      if (bestField?.kind === 'application' && !reasonBits.includes(bestField.text)) reasonBits.push(bestField.text);
    }
  }

  // Hints: application-level re-ranking only.
  let hintScore = 0;
  for (const h of hintTerms) {
    let best = 0;
    for (const f of doc.fields) {
      const q = matchQuality(h, f.tokens, f.compact);
      if (q > 0) {
        best = Math.max(best, q * Math.min(f.weight, 3.5));
        if (f.kind === 'application' && !reasonBits.includes(f.text)) reasonBits.push(f.text);
      }
    }
    hintScore += best;
  }
  score += Math.min(hintScore, 9);

  // Variants: must satisfy every spec constraint together. If none does, keep
  // the variants satisfying the most, and report the rest as not listed.
  let variantIds: string[] = [];
  let combo: string[] = [];
  if (variantConstraints.length > 0) {
    const counts = doc.variants.map((v) => ({
      id: v.variant.id,
      n: variantConstraints.filter((c) => c.ids.has(v.variant.id)).length,
    }));
    const max = Math.max(...counts.map((c) => c.n));
    variantIds = counts.filter((c) => c.n === max && max > 0).map((c) => c.id);
    // Never imply a combination exists: if no single model has every requested
    // spec, say so (the closest models are still shown).
    if (max < variantConstraints.length) {
      combo = variantConstraints.map((c) => c.term);
      score -= 1;
    }
  }
  // Spec terms never seen anywhere in this product.
  const unmet = terms.filter((t) => !matched.has(t) && isSpecTerm(t));
  score -= unmet.length * 2;

  return {
    doc,
    score,
    coverage: terms.length ? matched.size / terms.length : 0,
    matchedTerms: matched,
    strongTerms: strong,
    variantIds,
    unmet,
    combo,
    reason: reasonBits.slice(0, 2).join(' · '),
  };
}

function search(docs: Doc[], terms: string[], hintTerms: string[], termHints: TermHints = new Map()): Scored[] {
  if (terms.length === 0 && hintTerms.length === 0) return [];
  const nonSpec = nonSpecTerms(terms);
  const scored = docs.map((d) => scoreDoc(d, terms, hintTerms, termHints));
  let kept = scored.filter((s) => {
    if (terms.length === 0) return s.score >= 2.5;
    // Product words (sensor, plug, conveyor …) decide relevance; spec words
    // (M18, 24V, PNP …) narrow the models and are reported when not listed.
    if (nonSpec.length > 0) return nonSpecHits(s, terms) / nonSpec.length >= 0.5 && s.matchedTerms.size > 0;
    return s.matchedTerms.size > 0;
  });
  if (kept.length === 0) return [];

  // Best fit only: products matching the most product words, then the fewest unmet specs.
  if (nonSpec.length > 0) {
    const best = Math.max(...kept.map((s) => nonSpecHits(s, terms)));
    kept = kept.filter((s) => nonSpecHits(s, terms) === best);
    // …and of those, the ones whose name/application really says it.
    const bestStrong = Math.max(...kept.map((s) => strongHits(s, terms)));
    kept = kept.filter((s) => strongHits(s, terms) === bestStrong);
  }
  const minPenalty = Math.min(...kept.map(penalty));
  kept = kept.filter((s) => penalty(s) === minPenalty);

  kept.sort((a, b) => b.score - a.score || a.doc.product.sortOrder - b.doc.product.sortOrder);
  const top = kept[0].score;
  return kept.filter((s) => s.score >= top * 0.45);
}

// ── Reply helpers ───────────────────────────────────────────────────────────

const MAX_PRODUCTS = 5;
const PRICE_LABEL = /\b(m\.?\s?r\.?\s?p\.?|price|rate|cost|list price)\b/i;

function liveCategories(data: AssistantData): { categoryId: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const p of data.products) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([id]) => data.index.categoryById.has(id))
    .sort(([a], [b]) => (data.index.categoryById.get(a)!.sortOrder - data.index.categoryById.get(b)!.sortOrder))
    .map(([categoryId, count]) => ({ categoryId, count }));
}

function categoriesOf(data: AssistantData, products: Product[]) {
  const counts = new Map<string, number>();
  for (const p of products) counts.set(p.categoryId, (counts.get(p.categoryId) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([id]) => data.index.categoryById.has(id))
    .map(([categoryId, count]) => ({ categoryId, count }));
}

function enquiryTargets(hits: ProductHit[]): ActionTarget[] {
  return hits.slice(0, MAX_PRODUCTS).flatMap((h): ActionTarget[] =>
    h.variantIds.length > 0 && h.variantIds.length <= 2
      ? h.variantIds.map((variantId) => ({ kind: 'model', productId: h.productId, variantId }))
      : [{ kind: 'product', productId: h.productId }]
  );
}

const enquiryAction = (targets: ActionTarget[], label = 'Send an enquiry'): Action => ({ kind: 'enquiry', label, targets });
const BROWSE: Action = { kind: 'browse', label: 'Browse catalogue' };

const AVAILABILITY_NOTE =
  'Listed in our catalogue. Current stock, pricing and lead time are confirmed by our team when you send an enquiry.';

/** Everyday words that describe the setting, not the product — never reported as "not found". */
const GENERIC_WORDS = new Set(
  'machine machinery plant factory industry industrial project system equipment line process company work job panel application unit purpose detail customer client site area'
    .split(' ')
);

/** The customer's own spelling of a (stemmed) term. */
function asWritten(term: string, original: string): string {
  const m = new RegExp(`\\b${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[a-z]*`, 'i').exec(original);
  return m ? m[0] : term;
}

/**
 * Words of the request that none of the shown products mention (e.g. a brand we
 * don't list) — said plainly instead of silently ignored.
 */
function ignoredNotice(top: Scored[], terms: string[], original: string): Block | null {
  const ignored = terms.filter(
    (t) => t.length >= 4 && !isSpecTerm(t) && !GENERIC_WORDS.has(t) && !top.some((s) => s.matchedTerms.has(t))
  );
  if (ignored.length === 0) return null;
  const words = ignored.map((t) => `“${asWritten(t, original)}”`).join(', ');
  return {
    type: 'notice',
    tone: 'warn',
    text: `I couldn’t find ${words} in our catalogue, so these results are based on the rest of your request. Send an enquiry if you need exactly that — our team will check.`,
  };
}

/** Readable form of a term for messages ("ip67" → "IP67", "nonflush" → "Non-flush"). */
function displayTerm(t: string): string {
  if (t === 'amp') return 'Amps rating';
  if (t === 'v') return 'voltage';
  if (t.startsWith('non')) return `Non-${t.slice(3)}`;
  if (/^(npn|pnp|no|nc|ac|dc|ip\d+|m\d+(\.\d+)?)$/.test(t)) return t.toUpperCase();
  return t;
}

/** The customer's spec words as they wrote them ("24V", "16 amp", "PNP") for honest notices. */
function describeTerms(terms: string[], original: string): string[] {
  const parts: string[] = [];
  const usedUnits = new Set<string>();
  for (const t of terms) {
    if (/^\d/.test(t)) {
      const esc = t.replace('.', '\\.');
      const m = new RegExp(`\\b${esc}\\s*(a|amps?|amperes?|v|vdc|vac|volts?|w|watts?|mm|k|kohm|ohms?)\\b`, 'i').exec(original);
      if (m) {
        usedUnits.add(UNITS[m[1].toLowerCase()]?.split(' ')[0] ?? '');
        parts.push(m[0].trim());
        continue;
      }
      parts.push(t);
    }
  }
  for (const t of terms) {
    if (/^\d/.test(t) || usedUnits.has(t)) continue;
    parts.push(displayTerm(t));
  }
  return [...new Set(parts)];
}

function hitFromScored(s: Scored): ProductHit {
  const p = s.doc.product;
  let reason = s.reason;
  if (s.variantIds.length > 0) {
    const v = p.variants.find((x) => x.id === s.variantIds[0]);
    if (v) {
      const summary = s.variantIds.length === 1 ? variantTitle(p, v) : '';
      const n = s.variantIds.length;
      reason = summary ? `Matching model: ${summary}` : `${n} matching model${n > 1 ? 's' : ''}`;
    }
  }
  return { productId: p.id, variantIds: s.variantIds, reason };
}

function specRows(p: Product, v: ProductVariant | null, { excludePrice = false } = {}): SpecRow[] {
  const seen = new Set<string>();
  const rows: SpecRow[] = [];
  if (v) {
    for (const c of variantConfig(p, v)) {
      seen.add(c.option.name.toLowerCase());
      rows.push({ label: c.option.name, value: c.value.label });
    }
  }
  for (const s of [...(v?.specifications ?? []), ...p.specifications]) {
    const key = s.label.trim().toLowerCase();
    if (!s.value.trim() || seen.has(key)) continue;
    if (excludePrice && PRICE_LABEL.test(s.label)) continue;
    seen.add(key);
    rows.push({ label: s.label, value: s.unit ? `${s.value} ${s.unit}` : s.value });
  }
  return rows;
}

function priceRows(p: Product, variants: ProductVariant[]) {
  const rows: { productId: string; variantId: string | null; label: string; value: string }[] = [];
  const list = variants.length ? variants : p.variants.filter((v) => v.isActive);
  for (const v of list) {
    for (const s of v.specifications) {
      if (PRICE_LABEL.test(s.label) && s.value.trim()) {
        rows.push({ productId: p.id, variantId: v.id, label: `${variantTitle(p, v)} — ${s.label}`, value: s.unit ? `${s.value} ${s.unit}` : s.value });
      }
    }
  }
  for (const s of p.specifications) {
    if (PRICE_LABEL.test(s.label) && s.value.trim()) {
      rows.push({ productId: p.id, variantId: null, label: s.label, value: s.unit ? `${s.value} ${s.unit}` : s.value });
    }
  }
  return rows;
}

// ── Reply builders ──────────────────────────────────────────────────────────

function contactReply(): Reply {
  return {
    blocks: [
      { type: 'text', text: `You can reach ${company.name} directly — our team will be glad to help.` },
      { type: 'contact' },
    ],
    actions: [
      enquiryAction([], 'Open enquiry form'),
      { kind: 'whatsapp', label: 'WhatsApp us', message: `Hello ${company.name}, I would like to enquire about your products.` },
      { kind: 'call', label: 'Call now' },
    ],
    followUps: ['What products do you offer?', 'Which brands do you deal in?'],
    context: [],
  };
}

function overviewReply(data: AssistantData): Reply {
  const cats = liveCategories(data);
  return {
    blocks: [
      {
        type: 'text',
        text: `Our catalogue currently lists ${data.products.length} product${data.products.length === 1 ? '' : 's'} across ${cats.length} categor${cats.length === 1 ? 'y' : 'ies'}. Pick a category, or describe what you need — for example the application, size or rating.`,
      },
      { type: 'categories', title: 'Product categories', items: cats },
    ],
    actions: [BROWSE],
    followUps: ['Which brands do you deal in?', 'I need a sensor to detect metal parts'],
    context: [],
  };
}

function brandsReply(data: AssistantData): Reply {
  const counts = new Map<string, number>();
  for (const p of data.products) if (p.brandId) counts.set(p.brandId, (counts.get(p.brandId) ?? 0) + 1);
  const items = [...counts.entries()]
    .filter(([id]) => data.index.brandById.has(id))
    .sort(([a], [b]) => {
      const A = data.index.brandById.get(a)!;
      const B = data.index.brandById.get(b)!;
      return Number(B.isAuthorizedDealer) - Number(A.isAuthorizedDealer) || A.sortOrder - B.sortOrder;
    })
    .map(([brandId, count]) => ({ brandId, count }));
  const authorized = items.map((i) => data.index.brandById.get(i.brandId)!).filter((b) => b.isAuthorizedDealer);
  return {
    blocks: [
      {
        type: 'text',
        text:
          items.length === 0
            ? 'No brands are listed in our catalogue yet. Please send an enquiry and our team will help.'
            : `These brands are listed in our catalogue${authorized.length ? ` — we are an authorized dealer for ${authorized.map((b) => b.name).join(' and ')}` : ''}. Tap a brand to see its products.`,
      },
      { type: 'brands', items },
    ],
    actions: items.length ? [BROWSE] : [enquiryAction([], 'Open enquiry form')],
    followUps: ['What products do you offer?'],
    context: [],
  };
}

function notFoundReply(data: AssistantData, query: string, extra?: string): Reply {
  const cats = liveCategories(data);
  return {
    blocks: [
      {
        type: 'text',
        text: `I couldn't find a product in our catalogue that matches “${query.trim().slice(0, 80)}”. ${extra ?? ''}`.trim(),
      },
      {
        type: 'notice',
        tone: 'info',
        text: 'I only recommend items listed in our product database, so I won’t guess. Send your requirement through the enquiry form and our team will check availability and get back to you.',
      },
      ...(cats.length ? [{ type: 'categories' as const, title: 'You can also browse by category', items: cats }] : []),
    ],
    actions: [enquiryAction([], 'Send your requirement'), { kind: 'whatsapp', label: 'Ask on WhatsApp', message: `Hello ${company.name}, I am looking for: ${query.trim().slice(0, 200)}` }],
    followUps: ['What products do you offer?', 'Talk to the team'],
    context: [],
  };
}

function logisticsReply(hits: ProductHit[]): Reply {
  return {
    blocks: [
      {
        type: 'text',
        text: 'Delivery, lead time, warranty and commercial terms aren’t stored in our online catalogue, so I can’t quote them. Our team confirms these with your quotation.',
      },
      ...(hits.length ? [{ type: 'products' as const, items: hits, more: 0 }] : []),
    ],
    actions: [enquiryAction(enquiryTargets(hits), 'Send an enquiry'), { kind: 'call', label: 'Call us' }],
    followUps: [],
    context: hits.map(({ productId, variantIds }) => ({ productId, variantIds })),
  };
}

function priceReply(data: AssistantData, scored: Scored[], terms: string[] = [], original = ""): Reply {
  const rows: ReturnType<typeof priceRows> = [];
  for (const s of scored.slice(0, 3)) {
    const p = s.doc.product;
    const variants = s.variantIds.map((id) => p.variants.find((v) => v.id === id)!).filter(Boolean);
    rows.push(...priceRows(p, variants));
  }
  const hits = scored.slice(0, MAX_PRODUCTS).map(hitFromScored);
  const names = scored.slice(0, 3).map((s) => s.doc.product.name);
  const blocks: Block[] = [];
  if (rows.length > 0) {
    blocks.push(
      { type: 'text', text: `Here are the printed catalogue M.R.P. values stored for ${names.join(', ')}:` },
      { type: 'prices', rows: rows.slice(0, 12) },
      { type: 'notice', tone: 'info', text: 'These are M.R.P. values as printed in the manufacturer’s catalogue. Your final price is confirmed in our quotation.' }
    );
  } else {
    blocks.push(
      { type: 'text', text: `Prices for ${names.join(', ')} aren’t published in our online catalogue.` },
      { type: 'notice', tone: 'info', text: 'Send an enquiry with the model and quantity you need, and our team will share a quotation.' }
    );
  }
  blocks.push({ type: "products", items: hits, more: Math.max(0, scored.length - hits.length) });
  const ignored = ignoredNotice(scored.slice(0, 3), terms, original);
  if (ignored) blocks.push(ignored);
  return {
    blocks,
    actions: [enquiryAction(enquiryTargets(hits), 'Request a quotation')],
    followUps: ['Show specifications'],
    context: hits.map(({ productId, variantIds }) => ({ productId, variantIds })),
  };
}

function specsReply(data: AssistantData, scored: Scored[], terms: string[] = [], original = ""): Reply {
  const s = scored[0];
  const p = s.doc.product;
  const v = s.variantIds.length === 1 ? p.variants.find((x) => x.id === s.variantIds[0]) ?? null : null;
  const rows = specRows(p, v, { excludePrice: true });
  const hit = hitFromScored(s);
  const title = v ? `${p.name} — ${variantTitle(p, v)}` : p.name;
  const blocks: Block[] = [];
  if (rows.length) {
    blocks.push({ type: 'text', text: `Specifications listed in our catalogue for ${title}:` });
    blocks.push({ type: 'specs', productId: p.id, variantId: v?.id ?? null, title, rows });
  } else {
    blocks.push({ type: 'text', text: `No detailed specifications are listed for ${title} in our catalogue yet.` });
  }
  if (!v && s.variantIds.length > 1) {
    blocks.push({ type: 'notice', tone: 'info', text: `${s.variantIds.length} models match — open the product details to compare them, or name the exact model.` });
  }
  blocks.push({ type: 'notice', tone: 'info', text: 'Need a full datasheet or a value not shown here? Our team will share it on enquiry.' });
  blocks.push({ type: "products", items: [hit], more: 0 });
  const ignored = ignoredNotice([s], terms, original);
  if (ignored) blocks.push(ignored);
  return {
    blocks,
    actions: [enquiryAction(enquiryTargets([hit]), 'Enquire about this')],
    followUps: ['What is the price?'],
    context: [{ productId: p.id, variantIds: hit.variantIds }],
  };
}

function resultsReply(
  data: AssistantData,
  scored: Scored[],
  opts: { intro?: string; hintLabels: string[]; availability: boolean; listAll?: boolean; original?: string; terms?: string[] }
): Reply {
  const limit = opts.listAll ? 8 : MAX_PRODUCTS;
  const hits = scored.slice(0, limit).map(hitFromScored);
  const products = scored.map((s) => s.doc.product);
  const cats = categoriesOf(data, products);
  const blocks: Block[] = [];

  const intro =
    opts.intro ??
    (opts.hintLabels.length
      ? `For ${opts.hintLabels.slice(0, 2).join(' and ')}, these products from our catalogue fit your requirement:`
      : scored.length === 1
        ? 'Here’s the matching product from our catalogue:'
        : `I found ${scored.length} matching products in our catalogue:`);
  blocks.push({ type: 'text', text: intro });

  if (cats.length > 1) {
    blocks.push({ type: 'categories', title: 'Relevant categories', items: cats });
  }
  blocks.push({ type: 'products', items: hits, more: Math.max(0, scored.length - hits.length) });

  // Honest notes about requested specs the catalogue doesn't list.
  const top = scored.slice(0, limit);
  const original = opts.original ?? '';
  const unmet = [...new Set(top.flatMap((s) => s.unmet))];
  if (unmet.length > 0) {
    const all = top.every((s) => unmet.every((t) => s.unmet.includes(t)));
    const described = describeTerms(unmet, original);
    blocks.push({
      type: 'notice',
      tone: 'warn',
      text: `${described.map((p) => `“${p}”`).join(", ")} ${described.length > 1 ? "aren’t" : "isn’t"} listed for ${all ? (top.length === 1 ? "this product" : "these products") : "some of these products"} in our catalogue, so I can’t confirm ${described.length > 1 ? "them" : "it"}. Send an enquiry and our team will check whether it can be supplied.`,
    });
  }
  const ignored = ignoredNotice(top, opts.terms ?? [], original);
  if (ignored) blocks.push(ignored);
  for (const s of top.filter((x) => x.combo.length > 0)) {
    blocks.push({
      type: 'notice',
      tone: 'warn',
      text: `No single listed model of ${s.doc.product.name} has ${describeTerms(s.combo, original).map((p) => `“${p}”`).join(" + ")} together. The closest listed models are shown — our team can advise on enquiry.`,
    });
  }
  if (opts.availability) blocks.push({ type: 'notice', tone: 'info', text: AVAILABILITY_NOTE });

  const followUps: string[] = [];
  if (hits.length === 1) followUps.push('Show specifications', 'What is the price?');
  else if (hits.length > 1) followUps.push('What is the price?');

  return {
    blocks,
    actions: [enquiryAction(enquiryTargets(hits), hits.length > 1 ? 'Enquire about these' : 'Enquire about this'), BROWSE],
    followUps,
    context: hits.map(({ productId, variantIds }) => ({ productId, variantIds })),
  };
}

// ── Main entry ──────────────────────────────────────────────────────────────

const toScored = (doc: Doc, variantIds: string[] = []): Scored => ({
  doc,
  score: 1,
  coverage: 1,
  matchedTerms: new Set(),
  strongTerms: new Set(),
  variantIds,
  unmet: [],
  combo: [],
  reason: '',
});

/** Exact model numbers named in the query (matched on contiguous words, ignoring spaces/dashes). */
function findModels(docs: Doc[], tokens: string[]): { doc: Doc; variantIds: string[]; key: string }[] {
  const windows = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    let acc = '';
    for (let j = i; j < Math.min(tokens.length, i + 6); j++) {
      acc += tokens[j].replace(/[^a-z0-9]/g, '');
      windows.add(acc);
    }
  }
  const found: { doc: Doc; variantIds: string[]; key: string }[] = [];
  for (const doc of docs) {
    const ids = doc.variants
      .filter((v) => v.modelKey.length >= 3 && /\d/.test(v.modelKey) && windows.has(v.modelKey))
      .map((v) => v.variant.id);
    if (ids.length) {
      const key = doc.variants.find((v) => v.variant.id === ids[0])!.modelKey;
      found.push({ doc, variantIds: ids, key });
    }
  }
  // Prefer the longest model key (e.g. "IRL 636363 MI" over "IRL 63 MI").
  const longest = Math.max(0, ...found.map((f) => f.key.length));
  return found.filter((f) => f.key.length === longest);
}

/** Codes that look like model numbers but match nothing in the catalogue. */
function unknownCodes(docs: Doc[], tokens: string[]): string[] {
  const codes = tokens.filter(
    (t) => isCode(t) && !/^(m\d+(\.\d+)?|ip\d+|\d+(\.\d+)?(mm|v|a|w|k))$/.test(t)
  );
  return codes.filter(
    (c) =>
      !docs.some(
        (d) =>
          d.fields.some((f) => f.tokens.has(c) || f.compact.includes(c)) ||
          d.variants.some((v) => v.tokens.has(c) || v.compact.includes(c))
      )
  );
}

export function answer(input: string, data: AssistantData, context: Context = { items: [] }): Reply {
  const original = input.trim();
  const lower = original.toLowerCase();
  const intents = detectIntents(lower);

  if (data.products.length === 0) {
    return {
      blocks: [
        { type: 'text', text: 'Our product catalogue isn’t available right now, so I can’t look anything up.' },
        { type: 'notice', tone: 'info', text: 'Please send your requirement through the enquiry form or contact us directly — our team will help.' },
      ],
      actions: [enquiryAction([], 'Open enquiry form'), { kind: 'call', label: 'Call us' }],
      followUps: [],
      context: [],
    };
  }

  if (intents.greeting) {
    return {
      blocks: [
        {
          type: 'text',
          text: 'Hello! Tell me what you need — a product type, application, size, rating, brand or model number — and I’ll search our catalogue for matching products.',
        },
      ],
      actions: [],
      followUps: ['What products do you offer?', 'I need a sensor to detect metal parts', 'Which brands do you deal in?'],
      context: [],
    };
  }
  if (intents.thanks) {
    return {
      blocks: [{ type: 'text', text: 'You’re welcome! When you’re ready, send an enquiry and our team will confirm availability and pricing.' }],
      actions: [enquiryAction([], 'Open enquiry form')],
      followUps: [],
      context: [],
    };
  }

  const docs = buildDocs(data);
  const tokens = tokenize(applySynonyms(lower));
  const allowNo = keepNo(original, lower);
  const terms = [
    ...new Set(tokens.filter((t) => (t === 'no' ? allowNo : !STOPWORDS.has(t)) && t !== 'x' && t.length > 0)),
  ];
  const hintsHit = HINTS.filter((h) => h.pattern.test(lower));
  const hintTerms = [...new Set(hintsHit.flatMap((h) => h.terms))].filter((t) => !terms.includes(t));
  const hintLabels = hintsHit.map((h) => h.label).filter((l) => l !== 'detection');
  const termHints: TermHints = new Map(
    terms.map((t) => [t, [...new Set(HINTS.filter((h) => h.pattern.test(t)).flatMap((h) => h.terms))]])
  );

  // 1. Exact model numbers.
  const models = findModels(docs, tokens);
  if (models.length > 0) {
    const scored = models.map((m) => toScored(m.doc, m.variantIds));
    if (intents.price) return priceReply(data, scored);
    if (intents.specs) return specsReply(data, scored);
    if (intents.logistics) return logisticsReply(scored.map(hitFromScored));
    const reply = resultsReply(data, scored, {
      intro: `Yes — that model is listed in our catalogue:`,
      hintLabels: [], original,
      availability: true,
    });
    reply.followUps = ['Show specifications', 'What is the price?'];
    return reply;
  }

  // 2. Model-like codes we don't have — say so plainly.
  const unknown = unknownCodes(docs, tokens);
  if (unknown.length > 0 && terms.every((t) => unknown.includes(t) || !isCode(t))) {
    const others = terms.filter((t) => !unknown.includes(t));
    const related = others.length ? search(docs, others, hintTerms, termHints) : [];
    const codeList = unknown.map((c) => `“${c.toUpperCase()}”`).join(', ');
    if (related.length > 0) {
      const reply = resultsReply(data, related, {
        intro: `Model ${codeList} isn’t listed in our catalogue, so I can’t confirm it. These related products are listed:`,
        hintLabels: [], original,
        availability: false,
      });
      reply.blocks.push({ type: 'notice', tone: 'info', text: 'Send an enquiry with the exact model — our team will check whether it or an equivalent can be supplied.' });
      return reply;
    }
    return notFoundReply(data, original, `Model ${codeList} isn’t listed in our catalogue.`);
  }

  // 3. Conversation-level questions.
  if (intents.contact && terms.every((t) => /^(contact|call|phone|mobile|whatsapp|whats|app|email|address|location|located|shop|visit|timing|hour|open|direction|reach|number|team|talk)$/.test(t))) {
    return contactReply();
  }
  if (intents.brands && terms.every((t) => /^(brand|authori[sz]ed|dealership|deal|which|list)$/.test(t))) {
    return brandsReply(data);
  }
  if (intents.overview && terms.every((t) => /^(categor|categori|category|catalogue|catalog|range|product|offer|everything|sell)/.test(t))) {
    return overviewReply(data);
  }

  // 4. Brand named on its own → that brand's range.
  const brandHit = [...data.index.brandById.values()].find((b) => {
    const key = normalizeKey(b.name);
    if (key.length < 2) return false;
    const nameTerms = tokenize(b.name);
    return nameTerms.length > 0 && nameTerms.every((t) => tokens.includes(t)) && (key.length >= 3 || /\bda\b/.test(lower));
  });
  if (brandHit) {
    const brandTerms = new Set([...tokenize(brandHit.name), ...tokenize(brandHit.slug.replace(/-/g, ' ')), 'da']);
    const rest = terms.filter((t) => !brandTerms.has(t));
    const brandDocs = docs.filter((d) => d.product.brandId === brandHit.id);
    if (brandDocs.length === 0) {
      return notFoundReply(data, original, `No ${brandHit.name} products are listed in our catalogue right now.`);
    }
    if (rest.length === 0 && hintTerms.length === 0) {
      const scored = brandDocs.map((d) => toScored(d));
      if (intents.price) return priceReply(data, scored);
      const reply = resultsReply(data, scored, {
        intro: `${brandHit.isAuthorizedDealer ? `We are an authorized dealer for ${brandHit.name}. ` : ''}${brandHit.name} products listed in our catalogue (${scored.length}):`,
        hintLabels: [], original,
        availability: intents.availability,
        listAll: true,
      });
      reply.actions[0] = enquiryAction([{ kind: 'brand', brandId: brandHit.id }], `Enquire about the ${brandHit.name} range`);
      return reply;
    }
    const within = search(brandDocs, rest, hintTerms, termHints);
    if (within.length > 0) {
      if (intents.price) return priceReply(data, within, rest, original);
      if (intents.specs && within.length === 1) return specsReply(data, within, rest, original);
      return resultsReply(data, within, { hintLabels, availability: intents.availability, original, terms: rest });
    }
    const elsewhere = search(docs, rest, hintTerms, termHints);
    if (elsewhere.length > 0) {
      return resultsReply(data, elsewhere, {
        intro: `I couldn’t find that in our ${brandHit.name} listing. These products from other brands in our catalogue match your requirement:`,
        hintLabels: [], original,
        availability: intents.availability,
      });
    }
    return notFoundReply(data, original);
  }

  // 5. A category named on its own ("switches", "SMPS", "tower lights") → its full listing.
  if (terms.length > 0 && !intents.price && !intents.specs && !intents.logistics && terms.every((t) => !isSpecTerm(t))) {
    const category = [...data.index.categoryById.values()].find((c) => {
      const words = new Set(tokenize(c.name));
      const named = [...words].filter((w) => !STOPWORDS.has(w));
      // The request must name the whole category ("panel fans", not just "fan").
      return named.length > 0 && terms.length === named.length && terms.every((t) => words.has(t));
    });
    const inCategory = category ? docs.filter((d) => d.product.categoryId === category.id) : [];
    if (category && inCategory.length > 0) {
      return resultsReply(data, inCategory.map((d) => toScored(d)), {
        intro: `${category.name} listed in our catalogue (${inCategory.length}):`,
        hintLabels: [], original,
        availability: intents.availability,
        listAll: true,
      });
    }
  }

  // 6. Requirement search across the catalogue.
  let scored = search(docs, terms, hintTerms, termHints);

  // Follow-up on the previous answer ("price?", "M18?", "specs?"), keeping the models it named.
  const previous = context.items
    .map((item) => ({ doc: docs.find((d) => d.product.id === item.productId), variantIds: item.variantIds }))
    .filter((x): x is { doc: Doc; variantIds: string[] } => Boolean(x.doc));
  const onlyModifiers = terms.every((t) => isSpecTerm(t));
  if (previous.length > 0 && (terms.length === 0 || (onlyModifiers && (scored.length === 0 || scored.length > previous.length)))) {
    const refined = terms.length
      ? search(previous.map((x) => x.doc), terms, [])
      : previous.map((x) => toScored(x.doc, x.variantIds.filter((id) => x.doc.variants.some((v) => v.variant.id === id))));
    if (refined.length > 0) scored = refined;
  }

  if (scored.length === 0) {
    if (intents.logistics) return logisticsReply([]);
    if (intents.enquiry || (terms.length === 0 && (intents.price || intents.availability || intents.logistics))) {
      return {
        blocks: [
          {
            type: 'text',
            text: intents.price
              ? 'Prices are shared in our quotation. Tell me the product or model you need, or send your requirement through the enquiry form.'
              : 'Sure — send your requirement through the enquiry form and our team will get back to you with availability and pricing.',
          },
        ],
        actions: [enquiryAction([], 'Open enquiry form'), { kind: 'whatsapp', label: 'WhatsApp us', message: `Hello ${company.name}, I would like to enquire about your products.` }],
        followUps: ['What products do you offer?'],
        context: [],
      };
    }
    if (intents.contact) return contactReply();
    if (intents.overview || terms.length === 0) return overviewReply(data);
    return notFoundReply(data, original);
  }

  if (intents.logistics) return logisticsReply(scored.slice(0, MAX_PRODUCTS).map(hitFromScored));
  if (intents.price) return priceReply(data, scored, terms, original);
  if (intents.specs && (scored.length === 1 || scored[0].score > (scored[1]?.score ?? 0) * 1.5)) return specsReply(data, scored, terms, original);
  return resultsReply(data, scored, { hintLabels, availability: intents.availability, listAll: intents.listAll, original, terms });
}

/** A short welcome built from the live catalogue. */
export function welcome(data: AssistantData): Reply {
  const cats = liveCategories(data);
  return {
    blocks: [
      {
        type: 'text',
        text:
          data.products.length > 0
            ? `Hi! I’m the ${company.name} AI Assistant. Describe your requirement — product type, application, size, rating, brand or model number — and I’ll find matching products from our catalogue of ${data.products.length} products.`
            : `Hi! I’m the ${company.name} AI Assistant. Tell me what you’re looking for and I’ll help you find it.`,
      },
    ],
    actions: [],
    followUps: cats.length
      ? ['I need a sensor to detect metal parts', 'What products do you offer?', 'Which brands do you deal in?', 'Contact details']
      : ['Contact details'],
    context: [],
  };
}


