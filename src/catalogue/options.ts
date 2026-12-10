import type { Product, ProductOption, ProductOptionValue, ProductVariant } from './types';
import { normalizeKey } from './normalize';

// Helpers for configurable products.
//
// Availability is always derived from the variants that actually exist. A value
// is "available" only if some active variant has it in combination with the
// other values already chosen — never by assuming the full cross product of
// option values exists.

/** optionId → valueId */
export type Selection = Record<string, string>;

export interface ConfigPart {
  option: ProductOption;
  value: ProductOptionValue;
}

/** The variant's option values in option order, skipping unset or dangling ones. */
export function variantConfig(p: Product, v: ProductVariant): ConfigPart[] {
  const parts: ConfigPart[] = [];
  for (const option of p.options) {
    const valueId = v.optionValues[option.id];
    if (!valueId) continue;
    const value = option.values.find((x) => x.id === valueId);
    if (value) parts.push({ option, value });
  }
  return parts;
}

/** "M18 · PNP · NO · 3-wire" */
export function variantSummary(p: Product, v: ProductVariant): string {
  return variantConfig(p, v)
    .map((c) => c.value.label)
    .join(' · ');
}

/** Short human label for a variant: model number, else its configuration, else its name. */
export function variantTitle(p: Product, v: ProductVariant): string {
  return v.modelNumber || variantSummary(p, v) || v.name || 'Variant';
}

/**
 * Stable signature of a variant's option values (independent of option order),
 * used to detect two variants describing the same configuration.
 * Empty string when the variant sets no options.
 */
export function configKey(v: ProductVariant): string {
  return Object.entries(v.optionValues)
    .filter(([, val]) => val)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([o, val]) => `${o}=${val}`)
    .join('&');
}

export function matchesSelection(v: ProductVariant, sel: Selection): boolean {
  return Object.entries(sel).every(([optionId, valueId]) => v.optionValues[optionId] === valueId);
}

/** Options and values actually used by the given variants (unused ones are hidden from visitors). */
export function usedOptions(p: Product, variants: ProductVariant[]): ProductOption[] {
  return p.options
    .map((o) => {
      const used = new Set(variants.map((v) => v.optionValues[o.id]).filter(Boolean));
      return { ...o, values: o.values.filter((val) => used.has(val.id)) };
    })
    .filter((o) => o.values.length > 0);
}

/**
 * Whether choosing `valueId` for `optionId` (keeping the other current choices)
 * still leaves at least one real variant.
 */
export function isValueAvailable(variants: ProductVariant[], sel: Selection, optionId: string, valueId: string): boolean {
  const next = { ...sel, [optionId]: valueId };
  return variants.some((v) => matchesSelection(v, next));
}

/**
 * Choose a value. If it conflicts with earlier choices, keep only the earlier
 * choices that remain compatible, so the visitor never lands on a combination
 * that doesn't exist.
 */
export function selectValue(variants: ProductVariant[], sel: Selection, optionId: string, valueId: string): Selection {
  if (sel[optionId] === valueId) {
    const rest = { ...sel };
    delete rest[optionId];
    return rest;
  }
  const next: Selection = { [optionId]: valueId };
  for (const [o, val] of Object.entries(sel)) {
    if (o === optionId) continue;
    const candidate = { ...next, [o]: val };
    if (variants.some((v) => matchesSelection(v, candidate))) next[o] = val;
  }
  return next;
}

/**
 * Cartesian product of explicitly chosen values (admin "add combinations").
 * Options with no chosen values are left unset on every combination.
 */
export function combinations(choices: { optionId: string; valueIds: string[] }[]): Selection[] {
  return choices
    .filter((c) => c.valueIds.length > 0)
    .reduce<Selection[]>(
      (acc, c) => acc.flatMap((sel) => c.valueIds.map((val) => ({ ...sel, [c.optionId]: val }))),
      [{}]
    )
    .filter((sel) => Object.keys(sel).length > 0);
}

// ── Cross-product filters (website product grid) ────────────────────────────
// Options are per product, so filters group them by normalized name: every
// product's "Output type" feeds one "Output type" filter.

export interface Facet {
  key: string;
  name: string;
  values: { key: string; label: string; count: number }[];
}

/** facet key → value key */
export type FacetSelection = Record<string, string>;

function variantFacetPairs(p: Product, v: ProductVariant): Map<string, string> {
  return new Map(variantConfig(p, v).map((c) => [normalizeKey(c.option.name), normalizeKey(c.value.label)]));
}

/** Filters from the options of active variants; `count` = number of products offering the value. */
export function buildFacets(products: Product[]): Facet[] {
  const facets = new Map<string, { name: string; values: Map<string, { label: string; products: Set<string> }> }>();
  for (const p of products) {
    for (const v of p.variants) {
      if (!v.isActive) continue;
      for (const { option, value } of variantConfig(p, v)) {
        const fk = normalizeKey(option.name);
        const vk = normalizeKey(value.label);
        if (!fk || !vk) continue;
        const facet = facets.get(fk) ?? { name: option.name, values: new Map() };
        const entry = facet.values.get(vk) ?? { label: value.label, products: new Set<string>() };
        entry.products.add(p.id);
        facet.values.set(vk, entry);
        facets.set(fk, facet);
      }
    }
  }
  return [...facets.entries()].map(([key, f]) => ({
    key,
    name: f.name,
    values: [...f.values.entries()].map(([vk, e]) => ({ key: vk, label: e.label, count: e.products.size })),
  }));
}

/** True if ONE active variant has every selected value (not spread over several variants). */
export function matchesFacets(p: Product, sel: FacetSelection): boolean {
  const wanted = Object.entries(sel);
  if (wanted.length === 0) return true;
  return p.variants.some((v) => {
    if (!v.isActive) return false;
    const pairs = variantFacetPairs(p, v);
    return wanted.every(([fk, vk]) => pairs.get(fk) === vk);
  });
}

/** Translate a website filter selection into this product's option selection (to preselect the configurator). */
export function facetsToSelection(p: Product, sel: FacetSelection): Selection {
  const out: Selection = {};
  for (const [fk, vk] of Object.entries(sel)) {
    const option = p.options.find((o) => normalizeKey(o.name) === fk);
    const value = option?.values.find((v) => normalizeKey(v.label) === vk);
    if (option && value) out[option.id] = value.id;
  }
  return out;
}

// ── Presets offered in the admin editor ─────────────────────────────────────
// Starting points only — names and values are editable, and nothing becomes
// available on the website until a variant uses it.

export interface OptionPreset {
  group: string;
  name: string;
  values: string[];
}

export const OPTION_PRESETS: OptionPreset[] = [
  { group: 'Sensors', name: 'Output type', values: ['NPN', 'PNP'] },
  { group: 'Sensors', name: 'Contact', values: ['NO', 'NC'] },
  { group: 'Sensors', name: 'Wiring', values: ['2-wire', '3-wire'] },
  { group: 'Sensors', name: 'Size', values: ['M8', 'M12', 'M18', 'M30'] },
  { group: 'Sensors', name: 'Mounting', values: ['Flush', 'Non-flush'] },
  { group: 'Switches', name: 'Contacts', values: ['1 NO + 1 NC', '2 NO + 2 NC'] },
  { group: 'Switches', name: 'Actuator', values: [] },
  { group: 'General', name: 'Series', values: [] },
  { group: 'General', name: 'Current rating', values: [] },
];
