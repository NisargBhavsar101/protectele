// Bulk product import / export as a flat spreadsheet (CSV or Excel).
//
// Layout: one row per model (variant). Product columns are filled on the
// product's first row; further rows of the same product only need the Slug
// (or can leave Slug and Product name blank to continue the product above)
// plus their model columns. A product without models takes a single row.
//
// Multi-value cells put one entry per line (Alt+Enter in Excel):
//   Specifications   "Group > Label: Value {unit}"   group and {unit} optional
//   Images           "https://… | alt text"          first line = main image
//   Applications     one per line (or separated by ;)
//   Model options    "Output type: PNP; Contact: NO" (or one per line)
//
// Import rules:
//   • Products are matched by Slug, then by name (+ brand). Matches are
//     updated, everything else is created.
//   • A column left out of the file keeps the current value. A column that is
//     present but blank clears that value (name, slug and category are kept).
//   • When the file has any Model column, the listed models replace that
//     product's models. Existing models are matched by model number (or by
//     their options) so their ids and any columns left out are kept.
//   • Unknown categories, brands and families are created.
//   • Products not in the file are never touched.

import type { Brand, Catalogue, Category, Product, ProductFamily, ProductImage, ProductOption, ProductVariant, Specification } from './types';
import { newId, normalizeKey, slugify, tidyProduct } from './normalize';
import { validateProduct } from './validation';
import { variantConfig } from './options';
import type { Row, Sheet } from '@/lib/spreadsheet';

// ── Columns ─────────────────────────────────────────────────────────────────

const COLUMN_DEFS = [
  { key: 'slug', header: 'Slug', aliases: ['product slug', 'url slug', 'handle'], width: 30 },
  { key: 'name', header: 'Product name', aliases: ['name', 'product', 'title'], width: 34 },
  { key: 'category', header: 'Category', aliases: [], width: 22 },
  { key: 'brand', header: 'Brand', aliases: ['make', 'manufacturer'], width: 18 },
  { key: 'family', header: 'Family', aliases: ['product family', 'series', 'product line'], width: 22 },
  { key: 'status', header: 'Status', aliases: ['visibility'], width: 11 },
  { key: 'featured', header: 'Featured', aliases: [], width: 10 },
  { key: 'sortOrder', header: 'Sort order', aliases: ['order', 'position'], width: 10 },
  { key: 'shortDescription', header: 'Short description', aliases: ['summary'], width: 40 },
  { key: 'description', header: 'Description', aliases: ['long description'], width: 50 },
  { key: 'applications', header: 'Applications', aliases: ['uses'], width: 30 },
  { key: 'specifications', header: 'Specifications', aliases: ['specs', 'product specifications'], width: 44 },
  { key: 'images', header: 'Images', aliases: ['image urls', 'product images', 'image'], width: 44 },
  { key: 'modelNumber', header: 'Model number', aliases: ['model', 'model no', 'part number', 'part no', 'sku'], width: 18 },
  { key: 'modelName', header: 'Model name', aliases: ['variant name', 'variant'], width: 22 },
  { key: 'modelActive', header: 'Model active', aliases: ['active', 'in stock'], width: 12 },
  { key: 'modelOptions', header: 'Model options', aliases: ['options', 'configuration'], width: 34 },
  { key: 'modelSpecifications', header: 'Model specifications', aliases: ['model specs', 'variant specifications'], width: 40 },
  { key: 'modelImages', header: 'Model images', aliases: ['variant images'], width: 40 },
] as const;

type ColumnKey = (typeof COLUMN_DEFS)[number]['key'];
type Cells = Partial<Record<ColumnKey, string>>;

const MODEL_KEYS: ColumnKey[] = ['modelNumber', 'modelName', 'modelActive', 'modelOptions', 'modelSpecifications', 'modelImages'];

const HEADER_LOOKUP = new Map<string, ColumnKey>();
for (const c of COLUMN_DEFS) {
  for (const label of [c.header, c.key, ...c.aliases]) HEADER_LOOKUP.set(normalizeKey(label), c.key);
}

export const IMPORT_HEADERS = COLUMN_DEFS.map((c) => c.header);
const header = (key: ColumnKey) => COLUMN_DEFS.find((c) => c.key === key)!.header;

// ── Cell formats ────────────────────────────────────────────────────────────

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);

function formatSpec(s: Specification): string {
  return `${s.group ? `${s.group} > ` : ''}${s.label}: ${s.value}${s.unit ? ` {${s.unit}}` : ''}`;
}

function parseSpecs(cell: string, previous: Specification[], errors: string[], where: string): Specification[] {
  const byLabel = new Map(previous.map((s) => [normalizeKey(s.label), s]));
  const out: Specification[] = [];
  for (const line of lines(cell)) {
    const m = line.match(/^(.*?)\s*[:=]\s*(.*)$/);
    if (!m || !m[1] || !m[2]) {
      errors.push(`${where}: "${line}" should look like "Label: Value"`);
      continue;
    }
    const gt = m[1].indexOf(' > ');
    const group = gt >= 0 ? m[1].slice(0, gt).trim() : '';
    const label = gt >= 0 ? m[1].slice(gt + 3).trim() : m[1].trim();
    const unitMatch = m[2].match(/^(.*?)\s*\{([^{}]*)\}$/);
    const value = (unitMatch ? unitMatch[1] : m[2]).trim();
    const unit = unitMatch ? unitMatch[2].trim() : '';
    const prev = byLabel.get(normalizeKey(label));
    out.push({ id: prev?.id ?? newId(), group, label, value, unit, sortOrder: out.length });
  }
  return out;
}

const orderedImages = (images: ProductImage[]) =>
  [...images].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary) || a.sortOrder - b.sortOrder);

function formatImage(i: ProductImage): string {
  return i.alt ? `${i.url} | ${i.alt}` : i.url;
}

function parseImages(cell: string, previous: ProductImage[]): ProductImage[] {
  const byUrl = new Map(previous.map((i) => [i.url, i]));
  return lines(cell).map((line, n) => {
    const bar = line.indexOf(' | ');
    const url = (bar >= 0 ? line.slice(0, bar) : line).trim();
    const alt = bar >= 0 ? line.slice(bar + 3).trim() : (byUrl.get(url)?.alt ?? '');
    return { id: byUrl.get(url)?.id ?? newId(), url, alt, isPrimary: n === 0, sortOrder: n };
  });
}

function formatOptions(p: Product, v: ProductVariant): string {
  return variantConfig(p, v)
    .map((c) => `${c.option.name}: ${c.value.label}`)
    .join('; ');
}

function parseOptionPairs(cell: string, errors: string[], where: string): [string, string][] {
  const pairs: [string, string][] = [];
  for (const part of cell.split(/[;\n]/).map((s) => s.trim()).filter(Boolean)) {
    const m = part.match(/^(.*?)\s*[:=]\s*(.*)$/);
    if (!m || !m[1] || !m[2]) {
      errors.push(`${where}: option "${part}" should look like "Option: Value"`);
      continue;
    }
    pairs.push([m[1].trim(), m[2].trim()]);
  }
  return pairs;
}

function parseBool(s: string): boolean | null {
  const k = normalizeKey(s);
  if (['yes', 'y', 'true', '1', 'x', 'featured', 'active'].includes(k)) return true;
  if (['no', 'n', 'false', '0', 'inactive'].includes(k)) return false;
  return null;
}

function parseStatus(s: string): Product['status'] | null {
  const k = normalizeKey(s);
  if (['published', 'publish', 'live', 'visible', 'public'].includes(k)) return 'published';
  if (['draft', 'hidden', 'unpublished', 'private'].includes(k)) return 'draft';
  return null;
}

const yesNo = (b: boolean) => (b ? 'Yes' : 'No');

// ── Export ──────────────────────────────────────────────────────────────────

export function productsToRows(products: Product[], catalogue: Catalogue): Row[] {
  const cat = new Map(catalogue.categories.map((c) => [c.id, c.name]));
  const brand = new Map(catalogue.brands.map((b) => [b.id, b.name]));
  const fam = new Map(catalogue.families.map((f) => [f.id, f.name]));
  const rows: Row[] = [IMPORT_HEADERS];

  for (const p of products) {
    const productCells: Cells = {
      slug: p.slug,
      name: p.name,
      category: cat.get(p.categoryId) ?? '',
      brand: p.brandId ? (brand.get(p.brandId) ?? '') : '',
      family: p.familyId ? (fam.get(p.familyId) ?? '') : '',
      status: p.status,
      featured: yesNo(p.featured),
      sortOrder: String(p.sortOrder),
      shortDescription: p.shortDescription,
      description: p.description,
      applications: p.applications.join('\n'),
      specifications: p.specifications.map(formatSpec).join('\n'),
      images: orderedImages(p.images).map(formatImage).join('\n'),
    };
    const modelCells = (v: ProductVariant): Cells => ({
      modelNumber: v.modelNumber,
      modelName: v.name,
      modelActive: yesNo(v.isActive),
      modelOptions: formatOptions(p, v),
      modelSpecifications: v.specifications.map(formatSpec).join('\n'),
      modelImages: orderedImages(v.images).map(formatImage).join('\n'),
    });
    const toRow = (cells: Cells) => COLUMN_DEFS.map((c) => cells[c.key] ?? '');

    if (p.variants.length === 0) rows.push(toRow(productCells));
    p.variants.forEach((v, i) => rows.push(toRow(i === 0 ? { ...productCells, ...modelCells(v) } : { slug: p.slug, ...modelCells(v) })));
  }
  return rows;
}

export const COLUMN_WIDTHS = COLUMN_DEFS.map((c) => c.width);

const INSTRUCTIONS: Row[] = [
  ['Column', 'How to fill it'],
  ['Slug', 'Unique web address of the product (lowercase-with-hyphens). Used to find existing products. Leave blank on new products to generate it from the name.'],
  ['Product name', 'Required for new products.'],
  ['Category', 'Required for new products. A category that does not exist yet is created.'],
  ['Brand / Family', 'Optional. New brands and families are created. Blank = none.'],
  ['Status', '"published" (visible on the website) or "draft" (hidden). New products default to draft.'],
  ['Featured', 'Yes / No — featured products appear in the Featured section of the website.'],
  ['Sort order', 'Whole number; lower numbers are listed first.'],
  ['Applications', 'One per line (Alt+Enter in Excel) or separated by semicolons.'],
  ['Specifications', 'One per line: "Label: Value". Optional group and unit: "Electrical > Rated current: 16 {A}".'],
  ['Images', 'One per line: "https://example.com/photo.jpg | alt text". The first image is the main image.'],
  ['Model number … Model images', 'One row per model. Further rows of the same product only need the Slug (or leave Slug and Product name blank to continue the product above).'],
  ['Model options', 'The model\'s configuration, e.g. "Size: M18; Output type: PNP; Contact: NO".'],
  ['Model active', 'Yes / No — inactive models are hidden from visitors.'],
  ['', ''],
  ['Rules', ''],
  ['', 'Columns you remove from the sheet keep their current values. Columns that are present but blank are cleared.'],
  ['', 'If the sheet has any Model column, the models listed replace that product\'s models.'],
  ['', 'Products that are not in the sheet are not changed or deleted.'],
  ['', 'You will see a preview with every change and problem before anything is saved.'],
];

export function exportSheets(products: Product[], catalogue: Catalogue): Sheet[] {
  return [
    { name: 'Products', rows: productsToRows(products, catalogue), widths: COLUMN_WIDTHS },
    { name: 'Instructions', rows: INSTRUCTIONS, widths: [26, 110] },
  ];
}

/** Empty template with two worked examples. */
export function templateSheets(): Sheet[] {
  const ex = (cells: Cells) => COLUMN_DEFS.map((c) => cells[c.key] ?? '');
  return [
    {
      name: 'Products',
      widths: COLUMN_WIDTHS,
      rows: [
        IMPORT_HEADERS,
        ex({
          slug: 'example-rotary-switch',
          name: 'Example Rotary Switch',
          category: 'Switches',
          brand: 'Example Brand',
          status: 'draft',
          featured: 'No',
          shortDescription: 'Heavy duty rotary cam switch for control panels.',
          applications: 'Control panels\nMachine tools',
          specifications: 'Electrical > Rated current: 16 {A}\nElectrical > Rated voltage: 415 {V AC}\nMounting: Panel',
          images: 'https://example.com/rotary-switch.jpg | Example rotary switch',
        }),
        ex({
          slug: 'example-proximity-sensor',
          name: 'Example Proximity Sensor',
          category: 'Sensors',
          brand: 'Example Brand',
          status: 'draft',
          featured: 'Yes',
          shortDescription: 'Inductive sensor in M12 and M18 housings.',
          specifications: 'Supply voltage: 10–30 {V DC}',
          modelNumber: 'EX-M12-PNP-NO',
          modelOptions: 'Size: M12; Output type: PNP; Contact: NO',
          modelSpecifications: 'Sensing distance: 4 {mm}',
        }),
        ex({
          slug: 'example-proximity-sensor',
          modelNumber: 'EX-M18-PNP-NO',
          modelOptions: 'Size: M18; Output type: PNP; Contact: NO',
          modelSpecifications: 'Sensing distance: 8 {mm}',
        }),
      ],
    },
    { name: 'Instructions', rows: INSTRUCTIONS, widths: [26, 110] },
  ];
}

// ── Import ──────────────────────────────────────────────────────────────────

export interface ImportItem {
  /** Spreadsheet row numbers (1-based, header = 1). */
  rows: number[];
  action: 'create' | 'update' | 'unchanged';
  product: Product;
  previous?: Product;
  /** Short human summary of what changes, e.g. ["models 3 → 5", "featured"]. */
  changes: string[];
  errors: string[];
  warnings: string[];
}

export interface ImportPlan {
  /** Problems with the file as a whole; nothing can be imported. */
  fileErrors: string[];
  /** Headers that were not recognised (ignored). */
  ignoredColumns: string[];
  columns: ColumnKey[];
  items: ImportItem[];
  /** Taxonomy the import would create (only what valid items reference is saved). */
  newCategories: Category[];
  newBrands: Brand[];
  newFamilies: ProductFamily[];
}

interface Group {
  key: string;
  lines: number[];
  rows: Cells[];
}

function uniqueSlug(base: string, taken: Set<string>): string {
  const root = base || 'product';
  let slug = root;
  for (let n = 2; taken.has(slug); n++) slug = `${root}-${n}`;
  taken.add(slug);
  return slug;
}

export function planImport(sheetRows: Row[], catalogue: Catalogue): ImportPlan {
  const plan: ImportPlan = {
    fileErrors: [], ignoredColumns: [], columns: [], items: [], newCategories: [], newBrands: [], newFamilies: [],
  };
  if (sheetRows.length === 0) {
    plan.fileErrors.push('The file is empty.');
    return plan;
  }

  // ── Header ──
  const colIndex = new Map<ColumnKey, number>();
  sheetRows[0].forEach((h, i) => {
    if (!h) return;
    const key = HEADER_LOOKUP.get(normalizeKey(h));
    if (!key) plan.ignoredColumns.push(h);
    else if (colIndex.has(key)) plan.fileErrors.push(`The column "${header(key)}" appears twice.`);
    else colIndex.set(key, i);
  });
  plan.columns = [...colIndex.keys()];
  if (!colIndex.has('slug') && !colIndex.has('name')) {
    plan.fileErrors.push('The first row must contain column headings, including "Slug" or "Product name". Download the template to see the layout.');
  }
  if (sheetRows.length < 2) plan.fileErrors.push('The file has headings but no product rows.');
  if (plan.fileErrors.length) return plan;

  const has = (k: ColumnKey) => colIndex.has(k);
  const hasModels = MODEL_KEYS.some(has);

  // ── Group rows into products ──
  const groups: Group[] = [];
  const byKey = new Map<string, Group>();
  let current: Group | null = null;
  const orphanRows: number[] = [];

  sheetRows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const cells: Cells = {};
    for (const [k, idx] of colIndex) cells[k] = (r[idx] ?? '').trim();
    const slug = cells.slug ? slugify(cells.slug) : '';
    const name = cells.name ?? '';
    if (!slug && !name) {
      if (current) {
        current.lines.push(line);
        current.rows.push(cells);
      } else {
        orphanRows.push(line);
      }
      return;
    }
    const key = slug ? `slug:${slug}` : `name:${normalizeKey(name)}|${normalizeKey(cells.brand ?? '')}`;
    let g = byKey.get(key);
    if (!g) {
      g = { key, lines: [], rows: [] };
      byKey.set(key, g);
      groups.push(g);
    }
    g.lines.push(line);
    g.rows.push(cells);
    current = g;
  });
  if (orphanRows.length) {
    plan.fileErrors.push(`Row ${orphanRows.join(', ')}: no Slug or Product name, and no product above to add it to.`);
    return plan;
  }

  // ── Taxonomy resolution (creating what's missing) ──
  const catSlugs = new Set(catalogue.categories.map((c) => c.slug));
  const brandSlugs = new Set(catalogue.brands.map((b) => b.slug));
  const famSlugs = new Set(catalogue.families.map((f) => f.slug));
  const allCategories = () => [...catalogue.categories, ...plan.newCategories];
  const allBrands = () => [...catalogue.brands, ...plan.newBrands];
  const allFamilies = () => [...catalogue.families, ...plan.newFamilies];

  const findNamed = <T extends { name: string; slug: string }>(list: T[], text: string) => {
    const k = normalizeKey(text);
    const s = slugify(text);
    return list.find((x) => normalizeKey(x.name) === k) ?? list.find((x) => x.slug === s);
  };

  const resolveCategory = (text: string): string | null => {
    const found = findNamed(allCategories(), text);
    if (found) return found.id;
    if (!slugify(text)) return null;
    const c: Category = {
      id: newId(), slug: uniqueSlug(slugify(text), catSlugs), name: text, description: '',
      sortOrder: allCategories().length,
    };
    plan.newCategories.push(c);
    return c.id;
  };
  const resolveBrand = (text: string): string | null => {
    const found = findNamed(allBrands(), text);
    if (found) return found.id;
    if (!slugify(text)) return null;
    const b: Brand = {
      id: newId(), slug: uniqueSlug(slugify(text), brandSlugs), name: text, description: '', website: '',
      logoUrl: '', images: [], isAuthorizedDealer: false, sortOrder: allBrands().length,
    };
    plan.newBrands.push(b);
    return b.id;
  };
  const resolveFamily = (text: string, categoryId: string, brandId: string | null): string | null => {
    const k = normalizeKey(text);
    const candidates = allFamilies().filter((f) => f.categoryId === categoryId && (f.brandId === null || f.brandId === brandId));
    const found =
      candidates.find((f) => normalizeKey(f.name) === k && f.brandId === brandId) ??
      candidates.find((f) => normalizeKey(f.name) === k) ??
      candidates.find((f) => f.slug === slugify(text));
    if (found) return found.id;
    if (!slugify(text)) return null;
    const f: ProductFamily = {
      id: newId(), slug: uniqueSlug(slugify(text), famSlugs), name: text, categoryId, brandId, description: '',
      sortOrder: allFamilies().length,
    };
    plan.newFamilies.push(f);
    return f.id;
  };

  // ── Build products ──
  const productSlugs = new Set(catalogue.products.map((p) => p.slug));
  const claimed = new Set<string>(); // existing product ids already matched by an earlier group
  let nextSort = catalogue.products.reduce((m, p) => Math.max(m, p.sortOrder), 0) + 1;
  const working: Catalogue = { ...catalogue, products: [...catalogue.products] };

  for (const g of groups) {
    const errors: string[] = [];
    const where = g.lines.length === 1 ? `Row ${g.lines[0]}` : `Rows ${g.lines[0]}–${g.lines[g.lines.length - 1]}`;

    // One value per product field across the product's rows.
    const field = (k: ColumnKey): string => {
      let value = '';
      let at = 0;
      g.rows.forEach((r, i) => {
        const v = r[k] ?? '';
        if (!v) return;
        if (!value) {
          value = v;
          at = g.lines[i];
        } else if (k !== 'slug' && k !== 'name' && v !== value) {
          errors.push(`Rows ${at} and ${g.lines[i]} have different "${header(k)}" values for the same product.`);
        }
      });
      return value;
    };

    const slugCell = has('slug') ? slugify(field('slug')) : '';
    const nameCell = has('name') ? field('name') : '';
    const brandCell = has('brand') ? field('brand') : '';

    // Match an existing product.
    let previous = slugCell ? catalogue.products.find((p) => p.slug === slugCell) : undefined;
    if (!previous && nameCell) {
      const k = normalizeKey(nameCell);
      const sameName = catalogue.products.filter((p) => normalizeKey(p.name) === k && !claimed.has(p.id));
      const brandId = brandCell ? findNamed(allBrands(), brandCell)?.id ?? 'new' : null;
      previous = has('brand') ? sameName.find((p) => (p.brandId ?? null) === brandId) : sameName.length === 1 ? sameName[0] : undefined;
    }
    if (previous && claimed.has(previous.id)) {
      errors.push(`This product appears twice in the file (also as "${previous.slug}").`);
    }
    if (previous) claimed.add(previous.id);

    const p: Product = previous
      ? structuredClone(previous)
      : {
          id: newId(), slug: '', name: '', categoryId: '', brandId: null, familyId: null, shortDescription: '',
          description: '', applications: [], specifications: [], options: [], variants: [], images: [],
          featured: false, status: 'draft', sortOrder: nextSort++, createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };

    if (nameCell) p.name = nameCell;
    if (slugCell) p.slug = slugCell;
    else if (!previous) p.slug = uniqueSlug(slugify(p.name), productSlugs);
    if (slugCell && !previous) productSlugs.add(slugCell);

    if (has('category') && field('category')) {
      const id = resolveCategory(field('category'));
      if (id) p.categoryId = id;
      else errors.push(`${where}: category "${field('category')}" must contain letters or digits.`);
    }
    if (has('brand')) p.brandId = brandCell ? resolveBrand(brandCell) : null;
    if (has('family')) {
      const text = field('family');
      p.familyId = text && p.categoryId ? resolveFamily(text, p.categoryId, p.brandId) : null;
    } else if (p.familyId) {
      // Category or brand changed underneath a kept family: drop it rather than fail.
      const fam = allFamilies().find((f) => f.id === p.familyId);
      if (fam && (fam.categoryId !== p.categoryId || (fam.brandId && fam.brandId !== p.brandId))) p.familyId = null;
    }
    if (has('status') && field('status')) {
      const s = parseStatus(field('status'));
      if (s) p.status = s;
      else errors.push(`${where}: status "${field('status')}" must be "published" or "draft".`);
    }
    if (has('featured') && field('featured')) {
      const b = parseBool(field('featured'));
      if (b === null) errors.push(`${where}: Featured must be Yes or No (found "${field('featured')}").`);
      else p.featured = b;
    }
    if (has('sortOrder') && field('sortOrder')) {
      const n = Number(field('sortOrder'));
      if (Number.isInteger(n)) p.sortOrder = n;
      else errors.push(`${where}: Sort order must be a whole number (found "${field('sortOrder')}").`);
    }
    if (has('shortDescription')) p.shortDescription = field('shortDescription');
    if (has('description')) p.description = field('description');
    if (has('applications')) p.applications = field('applications').split(/[\n;]/).map((s) => s.trim()).filter(Boolean);
    if (has('specifications')) p.specifications = parseSpecs(field('specifications'), p.specifications, errors, where);
    if (has('images')) p.images = parseImages(field('images'), p.images);

    // ── Models ──
    if (hasModels) {
      const prevVariants = p.variants;
      const used = new Set<string>();
      const options: ProductOption[] = p.options.map((o) => ({ ...o, values: [...o.values] }));
      const signature = (pairs: [string, string][]) =>
        pairs.map(([o, v]) => `${normalizeKey(o)}=${normalizeKey(v)}`).sort().join('&');
      const prevSignature = (v: ProductVariant) =>
        signature(variantConfig(p, v).map((c) => [c.option.name, c.value.label] as [string, string]));

      const variants: ProductVariant[] = [];
      g.rows.forEach((r, i) => {
        if (!MODEL_KEYS.some((k) => r[k])) return;
        const at = `Row ${g.lines[i]}`;
        const modelNumber = r.modelNumber ?? '';
        const pairs = has('modelOptions') ? parseOptionPairs(r.modelOptions ?? '', errors, at) : [];

        let match = modelNumber
          ? prevVariants.find((v) => !used.has(v.id) && normalizeKey(v.modelNumber) === normalizeKey(modelNumber))
          : undefined;
        if (!match && pairs.length) {
          const sig = signature(pairs);
          match = prevVariants.find((v) => !used.has(v.id) && !v.modelNumber && prevSignature(v) === sig);
        }
        if (match) used.add(match.id);

        const v: ProductVariant = match
          ? structuredClone(match)
          : { id: newId(), modelNumber: '', name: '', isActive: true, optionValues: {}, specifications: [], images: [], sortOrder: 0 };
        v.sortOrder = variants.length;
        if (has('modelNumber')) v.modelNumber = modelNumber;
        if (has('modelName')) v.name = r.modelName ?? '';
        if (has('modelActive') && r.modelActive) {
          const b = parseBool(r.modelActive);
          if (b === null) errors.push(`${at}: Model active must be Yes or No (found "${r.modelActive}").`);
          else v.isActive = b;
        }
        if (has('modelOptions')) {
          v.optionValues = {};
          for (const [optName, valLabel] of pairs) {
            let opt = options.find((o) => normalizeKey(o.name) === normalizeKey(optName));
            if (!opt) {
              opt = { id: newId(), name: optName, values: [], sortOrder: options.length };
              options.push(opt);
            }
            let val = opt.values.find((x) => normalizeKey(x.label) === normalizeKey(valLabel));
            if (!val) {
              val = { id: newId(), label: valLabel, sortOrder: opt.values.length };
              opt.values.push(val);
            }
            if (v.optionValues[opt.id] && v.optionValues[opt.id] !== val.id) {
              errors.push(`${at}: option "${optName}" is given twice.`);
            }
            v.optionValues[opt.id] = val.id;
          }
        }
        if (has('modelSpecifications')) v.specifications = parseSpecs(r.modelSpecifications ?? '', v.specifications, errors, at);
        if (has('modelImages')) v.images = parseImages(r.modelImages ?? '', v.images);
        variants.push(v);
      });
      p.options = options;
      p.variants = variants;
    }

    // ── Validate against the catalogue as it will be after earlier rows ──
    const tidy = tidyProduct(p);
    const result = validateProduct(tidy, {
      ...working,
      categories: allCategories(),
      brands: allBrands(),
      families: allFamilies(),
    });
    const fieldName = (f: string) => {
      const m = f.match(/^variants\.(\d+)/);
      return m ? `model ${Number(m[1]) + 1}` : '';
    };
    for (const e of result.errors) errors.push(fieldName(e.field) ? `${fieldName(e.field)}: ${e.message}` : e.message);
    const warnings = result.warnings
      .filter((w) => !/alt text/i.test(w.message))
      .map((w) => (fieldName(w.field) ? `${fieldName(w.field)}: ${w.message}` : w.message));
    const missingAlt = result.warnings.filter((w) => /alt text/i.test(w.message)).length;
    if (missingAlt) warnings.push(`${missingAlt} image${missingAlt > 1 ? 's have' : ' has'} no alt text.`);

    const uniqueErrors = [...new Set(errors)];
    const strip = (x: Product) => stableJson({ ...x, createdAt: '', updatedAt: '' });
    const unchanged = previous && strip(tidy) === strip(tidyProduct(previous));
    const item: ImportItem = {
      rows: g.lines,
      action: !previous ? 'create' : unchanged ? 'unchanged' : 'update',
      product: tidy,
      previous,
      changes: previous ? describeChanges(previous, tidy) : [],
      errors: uniqueErrors,
      warnings: [...new Set(warnings)],
    };
    plan.items.push(item);
    if (uniqueErrors.length === 0) {
      const idx = working.products.findIndex((x) => x.id === tidy.id);
      if (idx >= 0) working.products[idx] = tidy;
      else working.products.push(tidy);
    }
  }

  return plan;
}

/** JSON with object keys sorted, so equal data always gives equal text. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)))
      : v
  );
}

function describeChanges(a: Product, b: Product): string[] {
  const out: string[] = [];
  const simple: [keyof Product, string][] = [
    ['name', 'name'], ['slug', 'slug'], ['categoryId', 'category'], ['brandId', 'brand'], ['familyId', 'family'],
    ['shortDescription', 'short description'], ['description', 'description'], ['sortOrder', 'sort order'],
  ];
  for (const [k, label] of simple) if (a[k] !== b[k]) out.push(label);
  if (a.status !== b.status) out.push(b.status === 'published' ? 'published' : 'moved to draft');
  if (a.featured !== b.featured) out.push(b.featured ? 'featured' : 'unfeatured');
  const json = stableJson;
  if (json(a.applications) !== json(b.applications)) out.push('applications');
  if (json(a.specifications) !== json(b.specifications)) out.push(`specs ${a.specifications.length} → ${b.specifications.length}`);
  if (json(a.images) !== json(b.images)) out.push(`images ${a.images.length} → ${b.images.length}`);
  if (a.variants.length !== b.variants.length) out.push(`models ${a.variants.length} → ${b.variants.length}`);
  else if (json(a.variants) !== json(b.variants) || json(a.options) !== json(b.options)) out.push('model details');
  return out;
}

/** Taxonomy that the valid items of a plan actually reference. */
export function neededTaxonomy(plan: ImportPlan, items: ImportItem[]) {
  const cats = new Set(items.map((i) => i.product.categoryId));
  const brands = new Set(items.map((i) => i.product.brandId).filter(Boolean));
  const fams = new Set(items.map((i) => i.product.familyId).filter(Boolean));
  const families = plan.newFamilies.filter((f) => fams.has(f.id));
  // A family's own category/brand must exist too.
  for (const f of families) {
    cats.add(f.categoryId);
    if (f.brandId) brands.add(f.brandId);
  }
  return {
    categories: plan.newCategories.filter((c) => cats.has(c.id)),
    brands: plan.newBrands.filter((b) => brands.has(b.id)),
    families,
  };
}
