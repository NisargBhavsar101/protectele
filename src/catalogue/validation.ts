import type { Brand, Catalogue, Category, Product, ProductFamily, ProductImage, SiteImage, Specification } from './types';
import { normalizeKey, SLUG_PATTERN } from './normalize';
import { configKey } from './options';
import { IMAGE_URL_PATTERN } from './images';

// Client-side validation. The database enforces the same uniqueness rules via
// unique indexes, so these checks give early, friendly feedback rather than
// being the only line of defence.

export interface ValidationIssue {
  /** Dotted path to the field, e.g. "variants.2.modelNumber". */
  field: string;
  message: string;
  /** Errors block saving; warnings are advisory (possible duplicates). */
  level: 'error' | 'warning';
  /** "Field is empty" issues — editors may hide these until a save attempt. */
  required?: boolean;
}

export interface ValidationResult {
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  ok: boolean;
}

function result(raw: ValidationIssue[]): ValidationResult {
  const issues = raw.map((i) => (/is required$|^Choose a /.test(i.message) ? { ...i, required: true } : i));
  const errors = issues.filter((i) => i.level === 'error');
  return { errors, warnings: issues.filter((i) => i.level === 'warning'), ok: errors.length === 0 };
}

function checkSpecs(specs: Specification[], path: string, issues: ValidationIssue[]) {
  const seen = new Map<string, number>();
  specs.forEach((s, i) => {
    if (!s.label) issues.push({ field: `${path}.${i}.label`, message: 'Specification label is required', level: 'error' });
    if (!s.value) issues.push({ field: `${path}.${i}.value`, message: 'Specification value is required', level: 'error' });
    const key = normalizeKey(s.label);
    if (!key) return;
    if (seen.has(key)) {
      issues.push({
        field: `${path}.${i}.label`,
        message: `Duplicate specification "${s.label}" (same as row ${seen.get(key)! + 1})`,
        level: 'error',
      });
    } else {
      seen.set(key, i);
    }
  });
}

const IMAGE_URL_MESSAGE = 'Image URL must start with https:// (or / for a site image)';

/** URL format, duplicates within one list, alt text. */
function checkImages(images: ProductImage[], path: string, issues: ValidationIssue[]) {
  const urls = new Set<string>();
  images.forEach((img, i) => {
    if (!IMAGE_URL_PATTERN.test(img.url)) {
      issues.push({ field: `${path}.${i}.url`, message: IMAGE_URL_MESSAGE, level: 'error' });
    }
    if (urls.has(img.url)) issues.push({ field: `${path}.${i}.url`, message: 'This image is already added', level: 'error' });
    urls.add(img.url);
    if (!img.alt) {
      issues.push({ field: `${path}.${i}.alt`, message: 'Add alt text for accessibility and SEO', level: 'warning' });
    }
  });
}

/** Validate a (tidied) product against the rest of the catalogue. */
export function validateProduct(p: Product, catalogue: Catalogue): ValidationResult {
  const issues: ValidationIssue[] = [];
  const others = catalogue.products.filter((o) => o.id !== p.id);

  // ── Core fields ──
  if (!p.name) issues.push({ field: 'name', message: 'Product name is required', level: 'error' });
  if (!p.slug) {
    issues.push({ field: 'slug', message: 'URL slug is required', level: 'error' });
  } else if (!SLUG_PATTERN.test(p.slug)) {
    issues.push({ field: 'slug', message: 'Use lowercase letters, numbers and single hyphens only', level: 'error' });
  } else {
    const clash = others.find((o) => o.slug === p.slug);
    if (clash) issues.push({ field: 'slug', message: `Slug already used by "${clash.name}"`, level: 'error' });
  }

  const category = catalogue.categories.find((c) => c.id === p.categoryId);
  if (!category) issues.push({ field: 'categoryId', message: 'Choose a category', level: 'error' });
  if (p.brandId && !catalogue.brands.some((b) => b.id === p.brandId)) {
    issues.push({ field: 'brandId', message: 'Selected brand no longer exists', level: 'error' });
  }

  // ── Family consistency ──
  if (p.familyId) {
    const fam = catalogue.families.find((f) => f.id === p.familyId);
    if (!fam) {
      issues.push({ field: 'familyId', message: 'Selected product family no longer exists', level: 'error' });
    } else {
      if (fam.categoryId !== p.categoryId) {
        issues.push({ field: 'familyId', message: `Family "${fam.name}" belongs to a different category`, level: 'error' });
      }
      if (fam.brandId && fam.brandId !== p.brandId) {
        issues.push({ field: 'familyId', message: `Family "${fam.name}" is specific to another brand`, level: 'error' });
      }
    }
  }

  // ── Duplicate product names ──
  const nameKey = normalizeKey(p.name);
  if (nameKey) {
    for (const o of others) {
      if (normalizeKey(o.name) !== nameKey) continue;
      if ((o.brandId ?? null) === (p.brandId ?? null)) {
        issues.push({ field: 'name', message: `A product named "${o.name}" already exists for this brand`, level: 'error' });
      } else {
        const b = catalogue.brands.find((x) => x.id === o.brandId);
        issues.push({
          field: 'name',
          message: `Similar product "${o.name}" exists under ${b ? b.name : 'no brand'} — is this a duplicate?`,
          level: 'warning',
        });
      }
    }
  }

  // ── Applications ──
  const appKeys = new Set<string>();
  p.applications.forEach((a, i) => {
    const k = normalizeKey(a);
    if (appKeys.has(k)) issues.push({ field: `applications.${i}`, message: `Duplicate application "${a}"`, level: 'error' });
    appKeys.add(k);
  });

  // ── Images ──
  checkImages(p.images, 'images', issues);
  if (p.status === 'published' && p.images.length === 0 && !p.variants.some((v) => v.images.length > 0)) {
    issues.push({ field: 'images', message: 'Published products should have at least one image', level: 'warning' });
  }

  // ── Specifications ──
  checkSpecs(p.specifications, 'specifications', issues);

  // ── Configuration options ──
  const optionKeys = new Map<string, number>();
  p.options.forEach((o, i) => {
    const path = `options.${i}`;
    const k = normalizeKey(o.name);
    if (!o.name) {
      issues.push({ field: `${path}.name`, message: 'Option name is required', level: 'error' });
    } else if (!k) {
      issues.push({ field: `${path}.name`, message: 'Option name must contain letters or digits', level: 'error' });
    } else if (optionKeys.has(k)) {
      issues.push({ field: `${path}.name`, message: `Option "${o.name}" is listed twice (row ${optionKeys.get(k)! + 1})`, level: 'error' });
    } else {
      optionKeys.set(k, i);
    }
    if (o.values.length === 0) {
      issues.push({ field: `${path}.values`, message: `Add at least one value for "${o.name || 'this option'}"`, level: 'error' });
    }
    const valueKeys = new Set<string>();
    o.values.forEach((v, j) => {
      const vk = normalizeKey(v.label);
      if (vk && valueKeys.has(vk)) {
        issues.push({ field: `${path}.values.${j}`, message: `Value "${v.label}" is listed twice`, level: 'error' });
      }
      valueKeys.add(vk);
    });
    if (o.values.length > 0 && !p.variants.some((v) => v.optionValues[o.id])) {
      issues.push({
        field: `${path}.name`,
        message: `No variant uses "${o.name || 'this option'}" yet — it stays hidden on the website until one does`,
        level: 'warning',
      });
    }
  });

  // ── Variants / model numbers (unique across the entire catalogue) ──
  const otherModels = new Map<string, string>();
  for (const o of others) {
    for (const v of o.variants) {
      const k = normalizeKey(v.modelNumber);
      if (k) otherModels.set(k, o.name);
    }
  }

  const ownModels = new Map<string, number>();
  const configs = new Map<string, number>();
  p.variants.forEach((v, i) => {
    const path = `variants.${i}`;
    const config = configKey(v);
    if (!v.modelNumber) {
      if (!config) {
        issues.push({
          field: `${path}.modelNumber`,
          message: p.options.length > 0 ? 'Enter a model number or choose at least one option' : 'Model number is required',
          level: 'error',
        });
      }
    } else {
      const k = normalizeKey(v.modelNumber);
      if (!k) {
        issues.push({ field: `${path}.modelNumber`, message: 'Model number must contain letters or digits', level: 'error' });
      } else if (ownModels.has(k)) {
        issues.push({ field: `${path}.modelNumber`, message: `Model number repeated (row ${ownModels.get(k)! + 1})`, level: 'error' });
      } else if (otherModels.has(k)) {
        issues.push({ field: `${path}.modelNumber`, message: `Model number already used by "${otherModels.get(k)}"`, level: 'error' });
      }
      ownModels.set(k, i);
    }

    // Two variants with identical option values can only be told apart by model number.
    if (config) {
      const prev = configs.get(config);
      if (prev === undefined) {
        configs.set(config, i);
      } else if (!v.modelNumber || !p.variants[prev].modelNumber) {
        issues.push({
          field: `${path}.config`,
          message: `Same configuration as variant ${prev + 1} — change an option or add model numbers to tell them apart`,
          level: 'error',
        });
      } else {
        issues.push({
          field: `${path}.config`,
          message: `Same options as variant ${prev + 1} (${p.variants[prev].modelNumber}) — consider an option that tells them apart`,
          level: 'warning',
        });
      }
    }

    for (const [optionId, valueId] of Object.entries(v.optionValues)) {
      const opt = p.options.find((o) => o.id === optionId);
      if (!opt || !opt.values.some((x) => x.id === valueId)) {
        issues.push({ field: `${path}.config`, message: 'A selected option value no longer exists', level: 'error' });
        break;
      }
    }
    checkSpecs(v.specifications, `${path}.specifications`, issues);
    checkImages(v.images, `${path}.images`, issues);
  });

  return result(issues);
}

type Taxonomy = { id: string; name: string; slug: string };

function checkTaxonomy<T extends Taxonomy>(item: T, all: T[], label: string): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const others = all.filter((o) => o.id !== item.id);
  if (!item.name.trim()) issues.push({ field: 'name', message: `${label} name is required`, level: 'error' });
  if (!item.slug) {
    issues.push({ field: 'slug', message: 'Slug is required', level: 'error' });
  } else if (!SLUG_PATTERN.test(item.slug)) {
    issues.push({ field: 'slug', message: 'Use lowercase letters, numbers and single hyphens only', level: 'error' });
  } else if (others.some((o) => o.slug === item.slug)) {
    issues.push({ field: 'slug', message: 'Slug already in use', level: 'error' });
  }
  return issues;
}

export function validateCategory(c: Category, catalogue: Catalogue): ValidationResult {
  const issues = checkTaxonomy(c, catalogue.categories, 'Category');
  const k = normalizeKey(c.name);
  const dup = catalogue.categories.find((o) => o.id !== c.id && normalizeKey(o.name) === k);
  if (k && dup) issues.push({ field: 'name', message: `Category "${dup.name}" already exists`, level: 'error' });
  return result(issues);
}

export function validateBrand(b: Brand, catalogue: Catalogue): ValidationResult {
  const issues = checkTaxonomy(b, catalogue.brands, 'Brand');
  const k = normalizeKey(b.name);
  const dup = catalogue.brands.find((o) => o.id !== b.id && normalizeKey(o.name) === k);
  if (k && dup) issues.push({ field: 'name', message: `Brand "${dup.name}" already exists`, level: 'error' });
  if (b.website && !/^https?:\/\//i.test(b.website)) {
    issues.push({ field: 'website', message: 'Website must start with http:// or https://', level: 'error' });
  }
  if (b.logoUrl && !IMAGE_URL_PATTERN.test(b.logoUrl)) {
    issues.push({ field: 'logoUrl', message: IMAGE_URL_MESSAGE, level: 'error' });
  }
  checkImages(b.images, 'images', issues);
  return result(issues);
}

export function validateSiteImages(images: SiteImage[]): ValidationResult {
  const issues: ValidationIssue[] = [];
  for (const slot of new Set(images.map((i) => i.slot))) {
    checkImages(images.filter((i) => i.slot === slot), slot, issues);
  }
  return result(issues);
}

export function validateFamily(f: ProductFamily, catalogue: Catalogue): ValidationResult {
  const issues = checkTaxonomy(f, catalogue.families, 'Family');
  if (!catalogue.categories.some((c) => c.id === f.categoryId)) {
    issues.push({ field: 'categoryId', message: 'Choose a category', level: 'error' });
  }
  const k = normalizeKey(f.name);
  const dup = catalogue.families.find(
    (o) => o.id !== f.id && normalizeKey(o.name) === k && o.categoryId === f.categoryId && (o.brandId ?? null) === (f.brandId ?? null)
  );
  if (k && dup) issues.push({ field: 'name', message: `Family "${dup.name}" already exists here`, level: 'error' });

  // Changing a family's category/brand must not orphan its products.
  const members = catalogue.products.filter((p) => p.familyId === f.id);
  if (members.some((p) => p.categoryId !== f.categoryId)) {
    issues.push({ field: 'categoryId', message: 'Some products in this family are in a different category', level: 'error' });
  }
  if (f.brandId && members.some((p) => p.brandId !== f.brandId)) {
    issues.push({ field: 'brandId', message: 'Some products in this family belong to a different brand', level: 'error' });
  }
  return result(issues);
}

/** Why an entity can't be deleted (referenced elsewhere), or null if it can. */
export function deletionBlocker(
  kind: 'category' | 'brand' | 'family',
  id: string,
  catalogue: Catalogue
): string | null {
  const field = kind === 'category' ? 'categoryId' : kind === 'brand' ? 'brandId' : 'familyId';
  const used = catalogue.products.filter((p) => p[field] === id).length;
  const fams = kind === 'family' ? 0 : catalogue.families.filter((f) => f[field as 'categoryId' | 'brandId'] === id).length;
  if (used || fams) {
    const parts = [used && `${used} product${used > 1 ? 's' : ''}`, fams && `${fams} famil${fams > 1 ? 'ies' : 'y'}`].filter(Boolean);
    return `In use by ${parts.join(' and ')}. Reassign them first.`;
  }
  return null;
}
