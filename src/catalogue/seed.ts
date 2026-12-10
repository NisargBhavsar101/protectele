// Initial catalogue — Protect Electricals' actual product range, transcribed from
// the owner's handwritten notes and manufacturer catalogue photos
// (Jai Balaji, DA, Kaycee, Pankaj).
//
// This file is the single source of truth for seed data:
//   • the browser uses it directly in local mode (no Supabase configured)
//   • `npm run db:seed-sql` turns it into supabase/seed.sql
// Keep it free of runtime imports (type-only imports are fine) so Node can
// execute it directly for the SQL generator.
//
// Rules followed:
//   • Model numbers, ratings, sizes and prices are copied exactly as printed in
//     the catalogue photos. Nothing is invented: products from the handwritten
//     notes without a catalogue page have no model numbers or ratings.
//   • Product photos in /public/products are made from those catalogue photos:
//     each product is cut out of the catalogue page (background, printed labels
//     and headers removed), sharpened and placed on a plain white background.
//     Range photos are composed from the individual model cutouts.
//     Model photos (/public/products/models) are only attached where the
//     catalogue prints that exact model / size under the picture. Photos whose
//     label can't be read (e.g. the Kaycee enclosure plate) stay product-level.
//   • Brand logos in /public/brands are cropped from each brand's own catalogue.
//   • No stock photography — empty image slots show a branded placeholder.
//   • Configuration options (size, contacts, rating, construction …) are only
//     seeded where the catalogue prints them, and only the combinations it shows
//     are listed as variants. Sensor output type (NPN/PNP), contact (NO/NC) and
//     wiring (2/3-wire) are not printed, so they are left for the admin to add
//     per stocked model — see OPTION_PRESETS in options.ts.
//   • Kaycee M.R.P. values are as printed in the catalogue — update when prices change.
//
// To confirm in the admin (#/admin):
//   • "DA" is mapped to the Dolphin Automation brand from company config.
//   • "Lubi" (SMPS), "3D" (lugs), "Dollex" and "EHI Lugs" are spelled as written in the notes.
//   • "JLS Series" came from the owner's message but is not on the catalogue page —
//     it is saved as a hidden draft until confirmed.
//   • Jai Balaji J32 3 AS is printed as "32 Amps Sgt." (straight) — kept as printed.

import type {
  Brand, Catalogue, Category, Product, ProductFamily, ProductImage, ProductOption, ProductVariant, Specification,
} from './types';

export const SEED_TIMESTAMP = '2026-11-28T00:00:00.000Z';

// Deterministic UUIDs so local data, SQL seed and URLs stay in sync.
const KIND = { category: 1, brand: 2, family: 3, product: 4, image: 5, spec: 6, variant: 7, option: 8, optionValue: 9, variantImage: 10 } as const;
function sid(kind: keyof typeof KIND, n: number): string {
  return `00000000-0000-4000-c000-${String(KIND[kind]).padStart(4, '0')}${String(n).padStart(8, '0')}`;
}

// ── Categories ──────────────────────────────────────────────────────────────
const categoryList: [slug: string, name: string, description: string][] = [
  ['switches', 'Switches', 'Limit switches, micro switches, rotary, foot, pull cord and beltsway switches.'],
  ['sensors', 'Sensors', 'Inductive, capacitive and photoelectric sensors for non-contact detection.'],
  ['counters-and-measuring', 'Counters & Measuring Machines', 'Mechanical stroke and revolution counters and length measuring machines.'],
  ['potentiometers', 'Potentiometers', 'Wire wound and conductive plastic potentiometers.'],
  ['plugs-and-sockets', 'Plugs & Sockets', 'Industrial plugs, sockets, connectors and wall mounting sockets.'],
  ['distribution-and-junction-boxes', 'Distribution & Junction Boxes', 'Distribution boxes with interlock, IP67 distribution boxes and junction boxes.'],
  ['power-supplies', 'SMPS', 'Switched mode power supplies for control panels and automation equipment.'],
  ['relays', 'Solid State Relays', 'Solid state relays for contactless load switching.'],
  ['signalling', 'Tower Lights', 'Tower lights for machine and process status signalling.'],
  ['cable-management', 'Lugs, Ties & Sleeving', 'Cable lugs, cable ties, tie mounts and sleeving.'],
  ['panel-accessories', 'Panel Fans & Accessories', 'Panel fans, telescopic brushes and other panel accessories.'],
];

export const seedCategories: Category[] = categoryList.map(([slug, name, description], i) => ({
  id: sid('category', i + 1),
  slug,
  name,
  description,
  sortOrder: i,
}));

const cat = (slug: string) => {
  const c = seedCategories.find((x) => x.slug === slug);
  if (!c) throw new Error(`Unknown seed category ${slug}`);
  return c.id;
};

// ── Brands ──────────────────────────────────────────────────────────────────
const brandList: [slug: string, name: string, authorized: boolean, description: string][] = [
  ['jai-balaji', 'Jai Balaji', true, 'Recognition of Quality Plus. ISO 9001:2008 certified.'],
  ['dolphin-automation', 'Dolphin Automation', true, 'DA — Appreciating Quality Automation.'],
  ['kaycee', 'Kaycee', false, 'Kaycee Industries Ltd.'],
  ['pankaj', 'Pankaj', false, 'Estd. 1959.'],
  ['protect-electricals', 'Protect Electricals', false, 'Manufactured in-house by Protect Electricals.'],
  ['essen', 'Essen', false, ''],
  ['salzer', 'Salzer', false, ''],
  ['mean-well', 'Mean Well', false, ''],
  ['lubi', 'Lubi', false, ''],
  ['dowells', 'Dowells', false, ''],
  ['3d', '3D', false, ''],
  ['dollex', 'Dollex', false, ''],
];

/** Logos cropped from each brand's own catalogue, in /public/brands. */
const BRAND_LOGOS: Record<string, string> = {
  'jai-balaji': 'jai-balaji.jpg',
  'dolphin-automation': 'dolphin-automation.jpg',
  pankaj: 'pankaj.jpg',
};

export const seedBrands: Brand[] = brandList.map(([slug, name, authorized, description], i) => ({
  id: sid('brand', i + 1),
  slug,
  name,
  description,
  website: '',
  logoUrl: BRAND_LOGOS[slug] ? `/brands/${BRAND_LOGOS[slug]}` : '',
  images: [],
  isAuthorizedDealer: authorized,
  sortOrder: i,
}));

const brand = (slug: string) => {
  const b = seedBrands.find((x) => x.slug === slug);
  if (!b) throw new Error(`Unknown seed brand ${slug}`);
  return b.id;
};

// ── Product families (cross-brand product lines) ────────────────────────────
const familyList: [slug: string, name: string, category: string, description: string][] = [
  ['limit-switches', 'Limit Switches', 'switches', 'Limit switches for position and presence detection.'],
  ['micro-switches', 'Micro Switches', 'switches', 'Snap action micro switches.'],
  ['foot-pull-cord-beltsway-switches', 'Foot, Pull Cord & Beltsway Switches', 'switches', 'Operator and conveyor safety switches.'],
  ['rotary-switches', 'Rotary Switches', 'switches', 'Multi-position rotary switches.'],
  ['proximity-sensors', 'Proximity Sensors', 'sensors', 'Inductive and capacitive proximity sensors.'],
  ['counters', 'Mechanical Counters', 'counters-and-measuring', 'Mechanical stroke and revolution counters.'],
  ['wire-wound-potentiometers', 'Wire Wound Potentiometers', 'potentiometers', 'Single turn wire wound potentiometers.'],
  ['conductive-plastic-potentiometers', 'Conductive Plastic Potentiometers', 'potentiometers', 'Rotary and linear conductive plastic potentiometers.'],
  ['industrial-plugs-and-sockets', 'Industrial Plugs & Sockets', 'plugs-and-sockets', 'Industrial plugs, sockets and connectors.'],
  ['cable-lugs', 'Cable Lugs', 'cable-management', 'Lugs for terminating cables.'],
  ['cable-ties-and-mounts', 'Cable Ties & Mounts', 'cable-management', 'Cable ties and tie mounts.'],
];

export const seedFamilies: ProductFamily[] = familyList.map(([slug, name, category, description], i) => ({
  id: sid('family', i + 1),
  slug,
  name,
  categoryId: cat(category),
  brandId: null,
  description,
  sortOrder: i,
}));

const family = (slug: string) => {
  const f = seedFamilies.find((x) => x.slug === slug);
  if (!f) throw new Error(`Unknown seed family ${slug}`);
  return f.id;
};

// ── Products ────────────────────────────────────────────────────────────────
type SpecRow = [label: string, value: string, group?: string];

interface SeedModel {
  /** Omitted when the catalogue shows the configuration but no part number. */
  model?: string;
  name?: string;
  /** Option name → value label; both must be declared in the product's `options`. */
  config?: Record<string, string>;
  specs?: SpecRow[];
}

interface SeedProduct {
  slug: string;
  name: string;
  category: string;
  brand?: string;
  family?: string;
  description: string;
  applications: string[];
  specs?: SpecRow[];
  /** Configuration axes: [option name, value labels in display order]. */
  options?: [name: string, values: string[]][];
  models?: SeedModel[];
  /** [file in /public/products, alt text] */
  images?: [file: string, alt: string][];
  /**
   * Model photos ([file in /public/products/models, alt]) keyed by model number,
   * or — for variants without one — by their option values joined with " / "
   * in the order written in `config`. Unknown keys fail the build.
   */
  modelImages?: Record<string, [file: string, alt: string][]>;
  featured?: boolean;
  draft?: boolean;
}

const JB_MARKS: SpecRow = ['Marks', 'ISI (IS 13947 Pt 5 Sec 1), CSA (C-US), CE', 'Certification'];
const JB_CE: SpecRow = ['Marks', 'CE', 'Certification'];
const JB_JUNCTION_SIZES = ['86 × 86 × 50', '96 × 96 × 60', '140 × 120 × 65', '200 × 160 × 100', '320 × 220 × 160', '300 × 300 × 170'];

const PLUG_OPTIONS: [string, string[]][] = [
  ['Current rating', ['16 Amps', '32 Amps', '63 Amps']],
  ['Construction', ['Straight', 'Angled']],
  ['Poles', ['2 pole + earth', '3 pole + N + earth']],
  ['Protection', ['IP44', 'IP67']],
];

const plug = (model: string, amps: string, construction: string, poles: string, ip: string): SeedModel => ({
  model,
  config: { 'Current rating': amps, Construction: construction, Poles: poles, Protection: ip },
});

/** One configuration per value of a single option, no part numbers. */
const configsOf = (option: string, values: string[]): SeedModel[] => values.map((v) => ({ config: { [option]: v } }));

const counter = (model: string, reset: string, mrp?: string): SeedModel => ({
  model,
  specs: [['Number of digits', '5'], ['Reset', reset], ...(mrp ? ([['M.R.P.', mrp]] as SpecRow[]) : [])],
});

const measuring = (model: string, knurled: string, rubber: string): SeedModel => ({
  model,
  specs: [
    ['Number of digits', '5'],
    ['Reset', 'Quick reset'],
    ['M.R.P. — knurled aluminium wheels', knurled],
    ['M.R.P. — rubber covered wheels', rubber],
  ],
});

const wireWound = (model: string, watt: string, res: string, size: string): SeedModel => ({
  model,
  specs: [['Power', watt], ['Resistance', res], ['Size', size]],
});

const seedProductList: SeedProduct[] = [
  // ════ Jai Balaji — distribution & junction boxes ════
  {
    slug: 'jai-balaji-distribution-box-with-interlock',
    name: 'Jai Balaji Distribution Box with Interlock',
    category: 'distribution-and-junction-boxes',
    brand: 'jai-balaji',
    description: 'Distribution boxes with interlock for welding, machine tools etc. Available in IRL and DB configurations.',
    applications: ['Welding machines', 'Machine tools', 'Workshop power distribution'],
    specs: [['Interlock', 'Yes'], JB_MARKS],
    models: [
      'IRL 636363 MI', 'IRL 323232 MI', 'IRL 161616 MI', 'IRL 63 MI', 'IRL 32 MI', 'IRL 16 MI',
      'DB 636363 MI', 'DB 633216 MI', 'DB 323232 MI', 'DB 161616 MI', 'DB 3216 M',
    ].map((model) => ({ model })),
    modelImages: {
      'IRL 636363 MI': [['jb-db-irl-636363-mi.jpg', 'Jai Balaji distribution box IRL 636363 MI']],
      'IRL 323232 MI': [['jb-db-irl-323232-mi.jpg', 'Jai Balaji distribution box IRL 323232 MI']],
      'IRL 161616 MI': [['jb-db-irl-161616-mi.jpg', 'Jai Balaji distribution box IRL 161616 MI']],
      'IRL 32 MI': [['jb-db-irl-32-mi.jpg', 'Jai Balaji distribution box IRL 32 MI']],
      'IRL 16 MI': [['jb-db-irl-16-mi.jpg', 'Jai Balaji distribution box IRL 16 MI']],
      'DB 636363 MI': [['jb-db-db-636363-mi.jpg', 'Jai Balaji distribution box DB 636363 MI']],
      'DB 633216 MI': [['jb-db-db-633216-mi.jpg', 'Jai Balaji distribution box DB 633216 MI']],
      'DB 323232 MI': [['jb-db-db-323232-mi.jpg', 'Jai Balaji distribution box DB 323232 MI']],
      'DB 3216 M': [['jb-db-db-3216-m.jpg', 'Jai Balaji distribution box DB 3216 M']],
      'IRL 63 MI': [
        ['jb-db-irl-63-mi-a.jpg', 'Jai Balaji distribution box IRL 63 MI'],
        ['jb-db-irl-63-mi-b.jpg', 'Jai Balaji distribution box IRL 63 MI, second version'],
      ],
    },
    images: [['jb-distribution-box-interlock.jpg', 'Jai Balaji distribution boxes with interlock, IRL and DB models']],
    featured: true,
  },
  {
    slug: 'jai-balaji-engineering-plastic-ip67-distribution-boxes',
    name: 'Jai Balaji Engineering Plastic IP67 Distribution Boxes',
    category: 'distribution-and-junction-boxes',
    brand: 'jai-balaji',
    description: 'IP67 engineering plastic distribution boxes — UL listed V2 flame retardant grade, 960° glow wire tested, anti-corrosive, anti-acid, unbreakable and fully insulated.',
    applications: ['Industrial power distribution', 'Outdoor and wet areas', 'Corrosive environments'],
    specs: [
      ['Material', 'Engineering plastic'],
      ['Protection', 'IP67'],
      ['Flame retardancy', 'UL listed V2 flame retardant grade'],
      ['Glow wire test', '960°'],
      ['Properties', 'Anti-corrosive, anti-acid, unbreakable, fully insulated'],
      JB_MARKS,
    ],
    models: [
      '216-65 MI', '216-35 MI', '216-15 MI', '216-34 MI', '216-315 I', '216-344 I', '216-155 I',
      '216-355', '216-344', '216-155', '216-153', '216-333', '216-1333', '216-133M', 'WM 16 I',
    ].map((model) => ({ model })),
    images: [['jb-ip67-distribution-boxes.jpg', 'Jai Balaji engineering plastic IP67 distribution boxes, M. No. 216 series']],
    featured: true,
  },
  {
    slug: 'jai-balaji-engineering-plastic-ip67-junction-boxes',
    name: 'Jai Balaji Engineering Plastic IP67 Junction Boxes with Connectors',
    category: 'distribution-and-junction-boxes',
    brand: 'jai-balaji',
    description: 'IP67 engineering plastic junction boxes with connectors, available in six sizes.',
    applications: ['Cable junctions', 'Wiring connections', 'Outdoor and wet areas'],
    specs: [
      ['Material', 'Engineering plastic'],
      ['Protection', 'IP67'],
      ['Connectors', 'Included'],
      JB_MARKS,
    ],
    options: [['Size', JB_JUNCTION_SIZES]],
    models: configsOf('Size', JB_JUNCTION_SIZES),
    images: [['jb-ip67-junction-boxes.jpg', 'Jai Balaji engineering plastic IP67 junction boxes with connectors']],
  },

  // ════ Jai Balaji — plugs, sockets & connectors ════
  {
    slug: 'jai-balaji-industrial-plugs',
    name: 'Jai Balaji Industrial Plugs',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'Industrial plugs in 16, 32 and 63 Amps, straight and angled, 2 pole + earth and 3 pole + N + earth, IP44 and IP67.',
    applications: ['Machine power connections', 'Portable equipment', 'Industrial installations'],
    specs: [JB_CE],
    options: PLUG_OPTIONS,
    models: [
      plug('J20 3 SP', '16 Amps', 'Straight', '2 pole + earth', 'IP44'),
      plug('J20 3 AP', '16 Amps', 'Angled', '2 pole + earth', 'IP44'),
      plug('J32 3 SP', '32 Amps', 'Straight', '2 pole + earth', 'IP44'),
      plug('J20 5 SP', '16 Amps', 'Straight', '3 pole + N + earth', 'IP44'),
      plug('J32 5 SP', '32 Amps', 'Straight', '3 pole + N + earth', 'IP67'),
      plug('J63 5 SP', '63 Amps', 'Straight', '3 pole + N + earth', 'IP67'),
    ],
    modelImages: {
      'J20 3 SP': [['jb-plug-j20-3-sp.jpg', 'Jai Balaji 16 Amps straight plug J20 3 SP, 2 pole + earth, IP44']],
      'J20 3 AP': [['jb-plug-j20-3-ap.jpg', 'Jai Balaji 16 Amps angled plug J20 3 AP, 2 pole + earth, IP44']],
      'J32 3 SP': [['jb-plug-j32-3-sp.jpg', 'Jai Balaji 32 Amps straight plug J32 3 SP, 2 pole + earth, IP44']],
      'J20 5 SP': [['jb-plug-j20-5-sp.jpg', 'Jai Balaji 16 Amps straight plug J20 5 SP, 3 pole + N + earth, IP44']],
      'J32 5 SP': [['jb-plug-j32-5-sp.jpg', 'Jai Balaji 32 Amps straight plug J32 5 SP, 3 pole + N + earth, IP67']],
      'J63 5 SP': [['jb-plug-j63-5-sp.jpg', 'Jai Balaji 63 Amps straight plug J63 5 SP, 3 pole + N + earth, IP67']],
    },
    images: [['jb-plugs.jpg', 'Jai Balaji industrial plugs J20 3 SP, J32 5 SP and J63 5 SP']],
    featured: true,
  },
  {
    slug: 'jai-balaji-industrial-sockets',
    name: 'Jai Balaji Industrial Sockets',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'Industrial sockets in 16, 32 and 63 Amps, 2 pole + earth and 3 pole + N + earth, IP44 and IP67.',
    applications: ['Panel mounted outlets', 'Power distribution', 'Industrial installations'],
    specs: [JB_CE],
    options: PLUG_OPTIONS,
    models: [
      plug('J20 3 SS', '16 Amps', 'Straight', '2 pole + earth', 'IP44'),
      plug('J20 3 AS', '16 Amps', 'Angled', '2 pole + earth', 'IP44'),
      plug('J32 3 AS', '32 Amps', 'Straight', '2 pole + earth', 'IP44'),
      plug('J16 5 AS', '16 Amps', 'Angled', '3 pole + N + earth', 'IP44'),
      plug('J32 5 AS', '32 Amps', 'Angled', '3 pole + N + earth', 'IP67'),
      plug('J63 5 AS', '63 Amps', 'Angled', '3 pole + N + earth', 'IP67'),
    ],
    modelImages: {
      'J20 3 SS': [['jb-socket-j20-3-ss.jpg', 'Jai Balaji 16 Amps straight socket J20 3 SS, 2 pole + earth, IP44']],
      'J20 3 AS': [['jb-socket-j20-3-as.jpg', 'Jai Balaji 16 Amps angled socket J20 3 AS, 2 pole + earth, IP44']],
      'J32 3 AS': [['jb-socket-j32-3-as.jpg', 'Jai Balaji 32 Amps socket J32 3 AS, 2 pole + earth, IP44']],
      'J16 5 AS': [['jb-socket-j16-5-as.jpg', 'Jai Balaji 16 Amps angled socket J16 5 AS, 3 pole + N + earth, IP44']],
      'J32 5 AS': [['jb-socket-j32-5-as.jpg', 'Jai Balaji 32 Amps angled socket J32 5 AS, 3 pole + N + earth, IP67']],
      'J63 5 AS': [['jb-socket-j63-5-as.jpg', 'Jai Balaji 63 Amps angled socket J63 5 AS, 3 pole + N + earth, IP67']],
    },
    images: [['jb-sockets.jpg', 'Jai Balaji industrial sockets J20 3 SS, J32 5 AS and J63 5 AS']],
  },
  {
    slug: 'jai-balaji-wall-mounting-sockets',
    name: 'Jai Balaji Wall Mounting Sockets',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'Wall mounting industrial sockets in enclosures.',
    applications: ['Workshop outlets', 'Wall mounted power points', 'Industrial installations'],
    specs: [JB_CE],
    images: [['jb-wall-mounting-sockets.jpg', 'Jai Balaji wall mounting sockets']],
  },
  {
    slug: 'jai-balaji-industrial-connectors',
    name: 'Jai Balaji Industrial Connectors',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'Industrial in-line connectors in 16 & 32 Amps and 63 Amps.',
    applications: ['Extension leads', 'Cable-to-cable connections', 'Portable equipment'],
    specs: [JB_CE],
    options: [['Current rating', ['16 & 32 Amps', '63 Amps']]],
    models: configsOf('Current rating', ['16 & 32 Amps', '63 Amps']),
    modelImages: {
      '16 & 32 Amps': [['../jb-connectors-16-32a.jpg', 'Jai Balaji 16 & 32 Amps connector']],
      '63 Amps': [['../jb-connectors-63a.jpg', 'Jai Balaji 63 Amps connector']],
    },
    images: [
      ['jb-connectors-16-32a.jpg', 'Jai Balaji 16 & 32 Amps connector'],
      ['jb-connectors-63a.jpg', 'Jai Balaji 63 Amps connector'],
    ],
  },
  {
    slug: 'jai-balaji-125-amps-plug-and-connector',
    name: 'Jai Balaji 125 Amps Plug & Connector',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'New 125 Amps industrial plug and 125 Amps connector.',
    applications: ['High current machine connections', 'Industrial power distribution'],
    specs: [['Current rating', '125 Amps']],
    options: [['Type', ['Plug', 'Connector']]],
    models: configsOf('Type', ['Plug', 'Connector']),
    modelImages: {
      'Plug': [['jb-125a-plug.jpg', 'Jai Balaji 125 Amps plug']],
      'Connector': [['jb-125a-connector.jpg', 'Jai Balaji 125 Amps connector']],
    },
    images: [['jb-125a-plug-connector.jpg', 'Jai Balaji 125 Amps plug and 125 Amps connector']],
  },
  {
    slug: 'jai-balaji-125-amps-sockets',
    name: 'Jai Balaji 125 Amps Sockets',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'New 125 Amps industrial sockets in straight and angled versions.',
    applications: ['High current outlets', 'Industrial power distribution'],
    specs: [['Current rating', '125 Amps']],
    options: [['Construction', ['Straight', 'Angled']]],
    models: configsOf('Construction', ['Straight', 'Angled']),
    modelImages: {
      'Straight': [['jb-125a-socket-straight.jpg', 'Jai Balaji 125 Amps straight socket']],
      'Angled': [['jb-125a-socket-angled.jpg', 'Jai Balaji 125 Amps angled socket']],
    },
    images: [['jb-125a-sockets.jpg', 'Jai Balaji 125 Amps straight and angled sockets']],
  },
  {
    slug: 'jai-balaji-16-amps-2-pin-plug-and-socket',
    name: 'Jai Balaji 16 Amps 2 Pin Plug & Socket',
    category: 'plugs-and-sockets',
    brand: 'jai-balaji',
    family: 'industrial-plugs-and-sockets',
    description: 'New 16 Amps 2 pin plug and 16 Amps 2 pin socket.',
    applications: ['Equipment connections', 'Power outlets'],
    specs: [['Current rating', '16 Amps'], ['Pins', '2 pin']],
    options: [['Type', ['Plug', 'Socket']]],
    models: configsOf('Type', ['Plug', 'Socket']),
    modelImages: {
      'Plug': [['jb-16a-2pin-plug.jpg', 'Jai Balaji 16 Amps 2 pin plug']],
      'Socket': [['jb-16a-2pin-socket.jpg', 'Jai Balaji 16 Amps 2 pin socket']],
    },
    images: [['jb-16a-2pin.jpg', 'Jai Balaji 16 Amps 2 pin plug and socket']],
  },

  // ════ Jai Balaji — switches ════
  {
    slug: 'jai-balaji-heavy-duty-limit-switches-jb2700',
    name: 'Jai Balaji Heavy Duty Limit Switches JB2700',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'JB2700 heavy duty limit switches.',
    applications: ['Heavy machinery', 'Cranes and hoists', 'Travel limit control'],
    specs: [['Series', 'JB2700'], ['Duty', 'Heavy duty'], JB_MARKS],
    images: [['jb-heavy-duty-jb2700.jpg', 'Jai Balaji JB2700 heavy duty limit switches']],
  },
  {
    slug: 'jai-balaji-heavy-duty-limit-switches-jc1125',
    name: 'Jai Balaji Heavy Duty Limit Switches JC1125',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'JC1125 heavy duty limit switches.',
    applications: ['Heavy machinery', 'Cranes and hoists', 'Travel limit control'],
    specs: [['Series', 'JC1125'], ['Duty', 'Heavy duty'], JB_MARKS],
    images: [['jb-heavy-duty-jc1125.jpg', 'Jai Balaji JC1125 heavy duty limit switches']],
  },
  {
    slug: 'jai-balaji-epha-flame-proof-switches',
    name: 'Jai Balaji EPHA Flame Proof Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'EPHA flame proof limit switches.',
    applications: ['Hazardous areas', 'Chemical and process plants'],
    specs: [['Series', 'EPHA'], ['Construction', 'Flame proof'], JB_MARKS],
    images: [['jb-epha-flameproof.jpg', 'Jai Balaji EPHA flame proof switches']],
  },
  {
    slug: 'jai-balaji-cee-em-45-series-limit-switches',
    name: 'Jai Balaji CEE EM 45 Series Limit Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'CEE EM 45 series limit switches.',
    applications: ['Machine position detection', 'Travel limit control'],
    specs: [['Series', 'CEE EM 45'], JB_MARKS],
    images: [['jb-cee-em45.jpg', 'Jai Balaji CEE EM 45 series limit switches']],
  },
  {
    slug: 'jai-balaji-jw-series-limit-switches',
    name: 'Jai Balaji JW Series Limit Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'JW series limit switches.',
    applications: ['Machine position detection', 'Travel limit control'],
    specs: [['Series', 'JW'], JB_MARKS],
    images: [['jb-jw-series.jpg', 'Jai Balaji JW series limit switches']],
  },
  {
    slug: 'jai-balaji-bc-9-limit-switches',
    name: 'Jai Balaji BC 9 Limit Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'BC 9 limit switches with a wide choice of actuators, in 1 NO + 1 NC and 2 NO + 2 NC contact versions.',
    applications: ['Machine position detection', 'Conveyor systems', 'Safety interlocks'],
    specs: [['Series', 'BC 9'], JB_MARKS],
    options: [['Contacts', ['1 NO + 1 NC', '2 NO + 2 NC']]],
    models: configsOf('Contacts', ['1 NO + 1 NC', '2 NO + 2 NC']),
    images: [['jb-bc9-limit.jpg', 'Jai Balaji BC 9 limit switches with different actuators']],
    featured: true,
  },
  {
    slug: 'jai-balaji-bc-9-mini-limit-switches',
    name: 'Jai Balaji BC 9 Mini Limit Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'BC 9 mini limit switches for compact installations.',
    applications: ['Compact machines', 'Position detection'],
    specs: [['Series', 'BC 9 Mini'], JB_MARKS],
    images: [['jb-bc9-mini-limit.jpg', 'Jai Balaji BC 9 mini limit switches']],
  },
  {
    slug: 'jai-balaji-bc-9-t-limit-switches',
    name: 'Jai Balaji BC 9 T Limit Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'BC 9 T limit switches, 1 NO + 1 NC only.',
    applications: ['Machine position detection', 'Travel limit control'],
    specs: [['Series', 'BC 9 T'], ['Contacts', '1 NO + 1 NC only'], JB_MARKS],
    images: [['jb-bc9t-limit.jpg', 'Jai Balaji BC 9 T limit switches']],
  },
  {
    slug: 'jai-balaji-precision-limit-switches',
    name: 'Jai Balaji Precision Limit Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'Precision limit switches.',
    applications: ['Precise position detection', 'Machine tools'],
    specs: [JB_MARKS],
    images: [['jb-precision-limit.jpg', 'Jai Balaji precision limit switches']],
  },
  {
    slug: 'jai-balaji-miniature-snap-action-switches',
    name: 'Jai Balaji Miniature Snap Action Switches',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'micro-switches',
    description: 'Miniature snap action (micro) switches with plain, lever and roller lever actuators.',
    applications: ['Equipment controls', 'Position sensing', 'Door interlocks'],
    specs: [JB_MARKS],
    images: [['jb-miniature-snap-action.jpg', 'Jai Balaji miniature snap action switches']],
  },
  {
    slug: 'jai-balaji-foot-switch',
    name: 'Jai Balaji Foot Switch',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'foot-pull-cord-beltsway-switches',
    description: 'Foot switches, available with or without guard.',
    applications: ['Machine operation', 'Presses', 'Hands-free control'],
    options: [['Guard', ['Without guard', 'With guard']]],
    models: configsOf('Guard', ['Without guard', 'With guard']),
    modelImages: {
      'Without guard': [['jb-foot-switch-without-guard.jpg', 'Jai Balaji foot switch']],
      'With guard': [['jb-foot-switch-with-guard.jpg', 'Jai Balaji foot switch with guard']],
    },
    images: [['jb-foot-switch.jpg', 'Jai Balaji foot switch and foot switch with guard']],
  },
  {
    slug: 'jai-balaji-pull-cord-switch',
    name: 'Jai Balaji Pull Cord Switch',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'foot-pull-cord-beltsway-switches',
    description: 'Pull cord switches for conveyor emergency stopping.',
    applications: ['Conveyor emergency stop', 'Material handling'],
    images: [['models/jb-pull-cord-switch.jpg', 'Jai Balaji pull cord switch']],
  },
  {
    slug: 'jai-balaji-beltsway-switch',
    name: 'Jai Balaji Beltsway Switch',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'foot-pull-cord-beltsway-switches',
    description: 'Beltsway switches for detecting conveyor belt misalignment.',
    applications: ['Conveyor belt monitoring', 'Material handling'],
    images: [['models/jb-beltsway-switch.jpg', 'Jai Balaji beltsway switch']],
  },
  {
    slug: 'jai-balaji-jls-series-limit-switch',
    name: 'Jai Balaji JLS Series Limit Switch',
    category: 'switches',
    brand: 'jai-balaji',
    family: 'limit-switches',
    description: 'JLS series limit switches from Jai Balaji.',
    applications: ['Machine position detection', 'Travel limit control'],
    draft: true,
  },
  {
    slug: 'jai-balaji-telescopic-brush',
    name: 'Jai Balaji Telescopic Brush',
    category: 'panel-accessories',
    brand: 'jai-balaji',
    description: 'Telescopic brushes from Jai Balaji.',
    applications: ['Electrical maintenance', 'Industrial equipment'],
  },
  {
    slug: 'jai-balaji-tower-lights',
    name: 'Jai Balaji Tower Lights',
    category: 'signalling',
    brand: 'jai-balaji',
    description: 'Tower lights from Jai Balaji for machine status signalling.',
    applications: ['Machine status indication', 'Process alarms'],
  },

  // ════ DA ════
  {
    slug: 'da-inductive-proximity-sensors',
    name: 'DA Inductive Proximity Sensors',
    category: 'sensors',
    brand: 'dolphin-automation',
    family: 'proximity-sensors',
    description: 'Inductive proximity sensors in cylindrical, rectangular, plug-in and special body styles. Ask us for the output and wiring versions available in your size.',
    applications: ['Metal object detection', 'Position sensing', 'Automation systems'],
    specs: [
      ['Sensing principle', 'Inductive (non-contact)', 'General'],
      ['Dimensions', 'All sizes in mm', 'General'],
      ['Accessories', 'Plug in lead', 'General'],
      ['Marks', 'CE', 'Certification'],
    ],
    // Body styles and sizes exactly as printed on the DA catalogue page. Mounting
    // is only set where the page prints F / NF / Flush.
    options: [
      ['Body style', ['Cylindrical', 'Rectangular', 'Plug-in', 'Full metal', 'Slot', 'Cam type', 'Micro switch type']],
      ['Size', [
        'M5 & M6.5', 'M8', 'M12', 'M18', 'M30', 'M50', 'M12 × 70', '18 × 60',
        '18 × 18 × 26', '18 × 18 × 36', '30 × 30 × 54', '17 × 17 × 54', '10 × 25 × 50', '10 mm',
      ]],
      ['Mounting', ['Flush', 'Non-flush']],
    ],
    models: [
      ...['M5 & M6.5', 'M8'].map((size) => ({ config: { 'Body style': 'Cylindrical', Size: size } })),
      { config: { 'Body style': 'Cylindrical', Size: 'M12', Mounting: 'Flush' } },
      { config: { 'Body style': 'Cylindrical', Size: 'M12', Mounting: 'Non-flush' } },
      ...['M18', 'M30', 'M50'].map((size) => ({ config: { 'Body style': 'Cylindrical', Size: size } })),
      { config: { 'Body style': 'Cylindrical', Size: 'M12 × 70', Mounting: 'Flush' } },
      ...['M12 × 70', '18 × 60'].map((size) => ({ config: { 'Body style': 'Cylindrical', Size: size } })),
      ...['18 × 18 × 26', '18 × 18 × 36', '30 × 30 × 54', '17 × 17 × 54', '10 × 25 × 50'].map((size) => ({
        config: { 'Body style': 'Rectangular', Size: size },
      })),
      ...['M8', 'M12', 'M30'].map((size) => ({ config: { 'Body style': 'Plug-in', Size: size } })),
      { config: { 'Body style': 'Full metal' } },
      { config: { 'Body style': 'Slot', Size: '10 mm' } },
      { config: { 'Body style': 'Cam type', Size: 'M50' } },
      { config: { 'Body style': 'Micro switch type' } },
    ],
    modelImages: {
      'Cylindrical / M5 & M6.5': [['da-ind-m5-m6-5.jpg', 'DA inductive proximity sensor, Cylindrical, M5 & M6.5']],
      'Cylindrical / M8': [['da-ind-m8.jpg', 'DA inductive proximity sensor, Cylindrical, M8']],
      'Cylindrical / M12 / Flush': [
        ['da-ind-m12-f-a.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Flush'],
        ['da-ind-m12-f-b.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Flush'],
      ],
      'Cylindrical / M12 / Non-flush': [
        ['da-ind-m12-nf-a.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Non-flush'],
        ['da-ind-m12-nf-b.jpg', 'DA inductive proximity sensor, Cylindrical, M12, Non-flush'],
      ],
      'Cylindrical / M18': [
        ['da-ind-m18-a.jpg', 'DA inductive proximity sensor, Cylindrical, M18'],
        ['da-ind-m18-b.jpg', 'DA inductive proximity sensor, Cylindrical, M18'],
        ['da-ind-m18-c.jpg', 'DA inductive proximity sensor, Cylindrical, M18'],
      ],
      'Cylindrical / M30': [['da-ind-m30.jpg', 'DA inductive proximity sensor, Cylindrical, M30']],
      'Cylindrical / M50': [['da-ind-m50.jpg', 'DA inductive proximity sensor, Cylindrical, M50']],
      'Cylindrical / M12 × 70 / Flush': [['da-ind-m12x70-flush.jpg', 'DA inductive proximity sensor, Cylindrical, M12 × 70, Flush']],
      'Cylindrical / M12 × 70': [['da-ind-m12x70.jpg', 'DA inductive proximity sensor, Cylindrical, M12 × 70']],
      'Cylindrical / 18 × 60': [['da-ind-18x60.jpg', 'DA inductive proximity sensor, Cylindrical, 18 × 60']],
      'Rectangular / 18 × 18 × 26': [['da-ind-18x18x26.jpg', 'DA inductive proximity sensor, Rectangular, 18 × 18 × 26']],
      'Rectangular / 18 × 18 × 36': [
        ['da-ind-18x18x36-a.jpg', 'DA inductive proximity sensor, Rectangular, 18 × 18 × 36'],
        ['da-ind-18x18x36-b.jpg', 'DA inductive proximity sensor, Rectangular, 18 × 18 × 36'],
      ],
      'Rectangular / 30 × 30 × 54': [
        ['da-ind-30x30x54-a.jpg', 'DA inductive proximity sensor, Rectangular, 30 × 30 × 54'],
        ['da-ind-30x30x54-b.jpg', 'DA inductive proximity sensor, Rectangular, 30 × 30 × 54'],
      ],
      'Rectangular / 17 × 17 × 54': [['da-ind-17x17x54.jpg', 'DA inductive proximity sensor, Rectangular, 17 × 17 × 54']],
      'Rectangular / 10 × 25 × 50': [['da-ind-10x25x50.jpg', 'DA inductive proximity sensor, Rectangular, 10 × 25 × 50']],
      'Plug-in / M8': [
        ['da-ind-m8-plug-in-a.jpg', 'DA inductive proximity sensor, Plug-in, M8'],
        ['da-ind-m8-plug-in-b.jpg', 'DA inductive proximity sensor, Plug-in, M8'],
      ],
      'Plug-in / M12': [['da-ind-m12-plug-in.jpg', 'DA inductive proximity sensor, Plug-in, M12']],
      'Plug-in / M30': [['da-ind-m30-plug-in.jpg', 'DA inductive proximity sensor, Plug-in, M30']],
      'Full metal': [['da-ind-full-metal.jpg', 'DA inductive proximity sensor, Full metal']],
      'Slot / 10 mm': [['da-ind-slot-10mm.jpg', 'DA inductive proximity sensor, Slot, 10 mm']],
      'Cam type / M50': [['da-ind-m50-cam.jpg', 'DA inductive proximity sensor, Cam type, M50']],
      'Micro switch type': [['da-ind-micro-switch.jpg', 'DA inductive proximity sensor, Micro switch type']],
    },
    images: [['da-inductive-sensors.jpg', 'DA inductive proximity sensors in cylindrical, rectangular and slot types']],
    featured: true,
  },
  {
    slug: 'da-capacitive-proximity-sensors',
    name: 'DA Capacitive Proximity Sensors',
    category: 'sensors',
    brand: 'dolphin-automation',
    family: 'proximity-sensors',
    description: 'Capacitive proximity sensors in M12, M18, M30 and M50 sizes.',
    applications: ['Level detection', 'Non-metal object detection', 'Packaging automation'],
    specs: [
      ['Sensing principle', 'Capacitive (non-contact)', 'General'],
      ['Marks', 'CE', 'Certification'],
    ],
    options: [['Size', ['M12', 'M18', 'M30', 'M50']]],
    models: configsOf('Size', ['M12', 'M18', 'M30', 'M50']),
    modelImages: {
      'M12': [['da-cap-m12.jpg', 'DA capacitive proximity sensor M12']],
      'M18': [['da-cap-m18.jpg', 'DA capacitive proximity sensor M18']],
      'M30': [['da-cap-m30.jpg', 'DA capacitive proximity sensor M30']],
      'M50': [['da-cap-m50.jpg', 'DA capacitive proximity sensor M50']],
    },
    images: [['da-capacitive-sensors.jpg', 'DA capacitive proximity sensors M12, M18, M30 and M50']],
  },
  {
    slug: 'da-photoelectric-sensors',
    name: 'DA Photoelectric Sensors',
    category: 'sensors',
    brand: 'dolphin-automation',
    description: 'Photoelectric sensors for non-contact detection using a light beam.',
    applications: ['Object detection', 'Counting', 'Packaging automation'],
    specs: [['Sensing principle', 'Photoelectric (light beam)']],
  },
  {
    slug: 'da-solid-state-relay',
    name: 'DA Solid State Relay (SSR)',
    category: 'relays',
    brand: 'dolphin-automation',
    description: 'Solid state relays for switching loads without mechanical contacts.',
    applications: ['Heater control', 'Temperature control', 'Industrial automation'],
    specs: [['Relay type', 'Solid state (no mechanical contacts)']],
  },

  // ════ Kaycee ════
  {
    slug: 'kaycee-junior-stroke-counter',
    name: 'Kaycee Junior Stroke Counter',
    category: 'counters-and-measuring',
    brand: 'kaycee',
    family: 'counters',
    description: '5 digit mechanical junior stroke counters with knob reset.',
    applications: ['Press machines', 'Stroke counting', 'Production monitoring'],
    models: [counter('JS', 'Knob reset', '₹607'), counter('JS5/CR/X2', 'Knob reset', '₹736')],
    images: [['kaycee-stroke-counter.jpg', 'Kaycee mechanical stroke counter']],
  },
  {
    slug: 'kaycee-senior-stroke-counter',
    name: 'Kaycee Senior Stroke Counter',
    category: 'counters-and-measuring',
    brand: 'kaycee',
    family: 'counters',
    description: '5 digit mechanical senior stroke counter with quick reset.',
    applications: ['Press machines', 'Stroke counting', 'Production monitoring'],
    models: [counter('ST', 'Quick reset', '₹1,650')],
    images: [['kaycee-stroke-counter.jpg', 'Kaycee mechanical stroke counter']],
  },
  {
    slug: 'kaycee-senior-revolution-counter',
    name: 'Kaycee Senior Revolution Counter',
    category: 'counters-and-measuring',
    brand: 'kaycee',
    family: 'counters',
    description: '5 digit mechanical senior revolution counters with quick reset.',
    applications: ['Rotating machinery', 'Revolution counting', 'Winding machines'],
    models: [counter('SR', 'Quick reset', '₹1,392'), { model: 'SR5RL/DB/1:2', specs: [['Number of digits', '5']] }],
    modelImages: {
      'SR5RL/DB/1:2': [['../kaycee-revolution-counter-sr5rl.jpg', 'Kaycee revolution counter type SR5RL/DB/1:2 with 5 digit display and reset lever']],
    },
    images: [
      ['kaycee-revolution-counter-sr5rl.jpg', 'Kaycee revolution counter type SR5RL/DB/1:2 with 5 digit display and reset lever'],
      ['kaycee-stroke-counter.jpg', 'Kaycee mechanical counter'],
    ],
    featured: true,
  },
  {
    slug: 'kaycee-measuring-machine',
    name: 'Kaycee Measuring Machine',
    category: 'counters-and-measuring',
    brand: 'kaycee',
    description: '5 digit measuring machines with quick reset, available with knurled aluminium wheels or rubber covered wheels.',
    applications: ['Cable length measurement', 'Fabric and sheet measurement', 'Production measurement'],
    specs: [['Wheel options', 'Knurled aluminium wheels, Rubber covered wheels']],
    models: [
      measuring('MM2', '₹2,214', '₹2,491'),
      measuring('MM3', '₹2,349', '₹2,625'),
      measuring('MM4', '₹2,724', '₹2,865'),
      measuring('MM5', '₹2,392', '₹2,668'),
      measuring('MM7', '₹3,135', '₹3,018'),
    ],
    images: [
      ['kaycee-measuring-machine-rubber.jpg', 'Kaycee measuring machine with rubber covered wheels'],
      ['kaycee-measuring-machine-knurled.jpg', 'Kaycee measuring machine with knurled aluminium wheels'],
    ],
    featured: true,
  },
  {
    slug: 'kaycee-micro-switches',
    name: 'Kaycee Micro Switches',
    category: 'switches',
    brand: 'kaycee',
    family: 'micro-switches',
    description: 'Kaycee micro switches with concealed terminals, in a wide range of actuator types and in metal enclosure with LH or RH conduit entry.',
    applications: ['Machine position sensing', 'Interlocks', 'Equipment controls'],
    specs: [
      ['Terminals', 'Concealed', 'General'],
      ['Enclosure option', 'Metal enclosure, LH or RH conduit entry', 'General'],
      ['Type 02', 'Short Roller Lever', 'Actuator types'],
      ['Type 03', 'Plain Roller Lever (Direct Acting)', 'Actuator types'],
      ['Type 04', 'Plain Roller Lever (Direct Acting)', 'Actuator types'],
      ['Type 20', 'Compact Overtravel Plunger', 'Actuator types'],
      ['Type 21', 'Extended Overtravel Plunger', 'Actuator types'],
      ['Type 22', 'Panel Mount Plunger', 'Actuator types'],
      ['Type 23', 'Panel Mount Roller Plunger', 'Actuator types'],
      ['Type 26', 'Short Plain Lever with Roller (Reverse Acting)', 'Actuator types'],
      ['Type 27', 'Medium Plain Lever (Reverse Acting)', 'Actuator types'],
      ['Type 28', 'Medium Plain Lever with Roller (Reverse Acting)', 'Actuator types'],
      ['Type 31', 'Auxiliary Panel Mount Plunger', 'Actuator types'],
      ['Type 32', 'Protected Overtravel Plunger', 'Actuator types'],
    ],
    models: [{ model: 'K1B9433/RH', name: 'Protected overtravel plunger in enclosure, right hand conduit entry' }],
    images: [
      ['kaycee-micro-switch-actuators.jpg', 'Kaycee micro switch actuator types'],
      ['kaycee-micro-switch-enclosure.jpg', 'Kaycee micro switch in metal enclosure'],
    ],
  },

  // ════ Pankaj ════
  {
    slug: 'pankaj-single-turn-wire-wound-potentiometers',
    name: 'Pankaj Single Turn Wire Wound Potentiometers',
    category: 'potentiometers',
    brand: 'pankaj',
    family: 'wire-wound-potentiometers',
    description: 'Single turn wire wound potentiometers from 1 Watt to 15 Watt. R.W-1 and R.W-3 are also available with high engineering plastic shaft.',
    applications: ['Speed setting', 'Setpoint adjustment', 'Control panels'],
    specs: [
      ['Type', 'Single turn wire wound'],
      ['High engineering plastic shaft', 'R.W-1 and R.W-3, 19 mm and 25 mm shaft'],
    ],
    models: [
      wireWound('R.W-1', '1 Watt', '25 to 25 KΩ', '24 mm ϕ × 16 mm height'),
      wireWound('R.W-3', '3 Watt', '25 to 25 KΩ', '40 mm ϕ × 20 mm height'),
      wireWound('R.W-5', '5 Watt', '50 to 50 KΩ', '48 mm ϕ × 28 mm height'),
      wireWound('R.W-7.5', '7.5 Watt', '50 to 50 KΩ', '48 mm ϕ × 38 mm height'),
      wireWound('R.W-15', '15 Watt', '50 to 50 KΩ', '91 mm ϕ × 38 mm height'),
    ],
    modelImages: {
      'R.W-1': [
        ['pankaj-rw-1.jpg', 'Pankaj R.W-1 wire wound potentiometer, 1 Watt'],
        ['pankaj-rw-1-plastic-shaft.jpg', 'Pankaj R.W-1 with high engineering plastic shaft, 19 mm and 25 mm'],
      ],
      'R.W-3': [
        ['pankaj-rw-3.jpg', 'Pankaj R.W-3 wire wound potentiometer, 3 Watt'],
        ['pankaj-rw-3-plastic-shaft.jpg', 'Pankaj R.W-3 with high engineering plastic shaft, 19 mm and 25 mm'],
      ],
      'R.W-5': [['pankaj-rw-5.jpg', 'Pankaj R.W-5 wire wound potentiometer, 5 Watt']],
      'R.W-7.5': [['pankaj-rw-7-5.jpg', 'Pankaj R.W-7.5 wire wound potentiometer, 7.5 Watt']],
      'R.W-15': [['pankaj-rw-15.jpg', 'Pankaj R.W-15 wire wound potentiometer, 15 Watt']],
    },
    images: [['pankaj-wire-wound.jpg', 'Pankaj single turn wire wound potentiometers R.W-1 to R.W-15']],
    featured: true,
  },
  {
    slug: 'pankaj-military-grade-potentiometers',
    name: 'Pankaj Military Grade Potentiometers (IP 65)',
    category: 'potentiometers',
    brand: 'pankaj',
    family: 'wire-wound-potentiometers',
    description: 'Military grade IP 65 potentiometers.',
    applications: ['Harsh environments', 'Defence and heavy equipment'],
    specs: [['Grade', 'Military'], ['Protection', 'IP 65']],
    models: [{ model: 'JR.W-1' }, { model: 'SR.W-3' }],
    modelImages: {
      'JR.W-1': [['pankaj-jrw-1.jpg', 'Pankaj JR.W-1 military grade IP 65 potentiometer']],
      'SR.W-3': [['pankaj-srw-3.jpg', 'Pankaj SR.W-3 military grade IP 65 potentiometer']],
    },
    images: [['pankaj-military-grade.jpg', 'Pankaj military grade IP 65 potentiometers JR.W-1 and SR.W-3']],
  },
  {
    slug: 'pankaj-rotary-conductive-plastic-servo-potentiometers',
    name: 'Pankaj Rotary Conductive Plastic Servo Potentiometers',
    category: 'potentiometers',
    brand: 'pankaj',
    family: 'conductive-plastic-potentiometers',
    description: 'Rotary conductive plastic servo potentiometers, including a hollow shaft version.',
    applications: ['Servo position feedback', 'Angle sensing', 'Automation systems'],
    specs: [['Type', 'Rotary conductive plastic servo']],
    models: [
      { model: 'RCP-35-A' },
      { model: 'RCP-35-AG' },
      { model: 'RCP-50-A' },
      { model: 'HSCP-50-A', name: 'Hollow shaft' },
    ],
    modelImages: {
      'RCP-35-A': [['pankaj-rcp-35-a.jpg', 'Pankaj RCP-35-A rotary conductive plastic servo potentiometer']],
      'RCP-35-AG': [['pankaj-rcp-35-ag.jpg', 'Pankaj RCP-35-AG rotary conductive plastic servo potentiometer']],
      'RCP-50-A': [['pankaj-rcp-50-a.jpg', 'Pankaj RCP-50-A rotary conductive plastic servo potentiometer, front and label']],
      'HSCP-50-A': [['pankaj-hscp-50-a.jpg', 'Pankaj HSCP-50-A hollow shaft servo potentiometer']],
    },
    images: [['pankaj-rcp-servo.jpg', 'Pankaj rotary conductive plastic servo potentiometers RCP-35-A, RCP-35-AG, RCP-50-A and HSCP-50-A']],
  },
  {
    slug: 'pankaj-linear-conductive-plastic-potentiometers',
    name: 'Pankaj Linear Conductive Plastic Potentiometers',
    category: 'potentiometers',
    brand: 'pankaj',
    family: 'conductive-plastic-potentiometers',
    description: 'Linear conductive plastic potentiometers with 10 mm and 20 mm travel.',
    applications: ['Linear position feedback', 'Stroke measurement'],
    models: [
      { model: 'LCP-10', specs: [['Travel', '10 mm']] },
      { model: 'LCP-20', specs: [['Travel', '20 mm']] },
    ],
    images: [['pankaj-lcp-linear.jpg', 'Pankaj LCP-10 and LCP-20 linear potentiometers']],
  },
  {
    slug: 'pankaj-short-stroke-conductive-plastic-potentiometer',
    name: 'Pankaj Short Stroke Conductive Plastic Potentiometer',
    category: 'potentiometers',
    brand: 'pankaj',
    family: 'conductive-plastic-potentiometers',
    description: 'Short stroke conductive plastic potentiometer with lead and connector.',
    applications: ['Linear position feedback', 'Short stroke measurement'],
    models: [{ model: 'LCP-20-V' }],
    images: [['pankaj-lcp-20-v.jpg', 'Pankaj LCP-20-V short stroke conductive plastic potentiometer']],
  },
  {
    slug: 'pankaj-multi-wire-conductive-plastic-potentiometer',
    name: 'Pankaj Multi Wire Conductive Plastic Potentiometer',
    category: 'potentiometers',
    brand: 'pankaj',
    family: 'conductive-plastic-potentiometers',
    description: 'New multi wire conductive plastic potentiometer with lead and connector.',
    applications: ['Linear position feedback', 'Automation systems'],
    models: [{ model: 'MW-CP-20' }],
    images: [['pankaj-mw-cp.jpg', 'Pankaj MW-CP-20 multi wire conductive plastic potentiometer']],
  },

  // ════ Other brands from the handwritten notes ════
  {
    slug: 'essen-limit-switch',
    name: 'Essen Limit Switch',
    category: 'switches',
    brand: 'essen',
    family: 'limit-switches',
    description: 'Essen limit switches for position and presence detection.',
    applications: ['Machine position detection', 'Travel limit control'],
  },
  {
    slug: 'essen-micro-switch',
    name: 'Essen Micro Switch',
    category: 'switches',
    brand: 'essen',
    family: 'micro-switches',
    description: 'Essen micro switches for snap action switching.',
    applications: ['Position sensing', 'Equipment controls'],
  },
  {
    slug: 'salzer-rotary-switch',
    name: 'Salzer Rotary Switch',
    category: 'switches',
    brand: 'salzer',
    family: 'rotary-switches',
    description: 'Salzer rotary switches for selection and changeover in control circuits.',
    applications: ['Mode selection', 'Changeover switching', 'Control panels'],
  },
  {
    slug: 'mean-well-smps',
    name: 'Mean Well SMPS',
    category: 'power-supplies',
    brand: 'mean-well',
    description: 'Mean Well switched mode power supplies.',
    applications: ['Control panels', 'Automation equipment'],
  },
  {
    slug: 'lubi-smps',
    name: 'Lubi SMPS',
    category: 'power-supplies',
    brand: 'lubi',
    description: 'Lubi switched mode power supplies.',
    applications: ['Control panels', 'Automation equipment'],
  },
  {
    slug: 'protect-electricals-tower-lights',
    name: 'Protect Electricals Tower Lights',
    category: 'signalling',
    brand: 'protect-electricals',
    description: 'Tower lights manufactured by Protect Electricals.',
    applications: ['Machine status indication', 'Process alarms', 'Production lines'],
    specs: [['Manufacturer', 'Protect Electricals (in-house)']],
  },
  {
    slug: 'protect-electricals-sleeving',
    name: 'Protect Electricals Sleeving (All Types)',
    category: 'cable-management',
    brand: 'protect-electricals',
    description: 'All types of sleeving, manufactured by Protect Electricals.',
    applications: ['Cable insulation', 'Wire harness protection', 'Panel wiring'],
    specs: [['Manufacturer', 'Protect Electricals (in-house)']],
  },
  {
    slug: 'dowells-cable-lugs',
    name: 'Dowells Cable Lugs',
    category: 'cable-management',
    brand: 'dowells',
    family: 'cable-lugs',
    description: 'Dowells cable lugs.',
    applications: ['Cable termination', 'Panel wiring'],
  },
  {
    slug: '3d-cable-lugs',
    name: '3D Cable Lugs',
    category: 'cable-management',
    brand: '3d',
    family: 'cable-lugs',
    description: '3D cable lugs.',
    applications: ['Cable termination', 'Panel wiring'],
  },
  {
    slug: 'dollex-ehi-lugs',
    name: 'Dollex EHI Lugs',
    category: 'cable-management',
    brand: 'dollex',
    family: 'cable-lugs',
    description: 'EHI lugs from Dollex.',
    applications: ['Cable termination', 'Panel wiring'],
  },
  {
    slug: 'dollex-cable-ties',
    name: 'Dollex Cable Ties',
    category: 'cable-management',
    brand: 'dollex',
    family: 'cable-ties-and-mounts',
    description: 'Dollex cable ties.',
    applications: ['Cable bundling', 'Panel wiring'],
  },
  {
    slug: 'dollex-tie-mounts',
    name: 'Dollex Tie Mounts',
    category: 'cable-management',
    brand: 'dollex',
    family: 'cable-ties-and-mounts',
    description: 'Dollex tie mounts for fixing cable ties.',
    applications: ['Cable routing', 'Panel wiring'],
  },
  {
    slug: 'dollex-panel-fan',
    name: 'Dollex Panel Fan',
    category: 'panel-accessories',
    brand: 'dollex',
    description: 'Dollex panel fans for control panel ventilation.',
    applications: ['Control panel cooling', 'Enclosure ventilation'],
  },
];

let specCounter = 0;
let variantCounter = 0;
// Variants without a model number use a separate id range, so adding them never
// shifts the ids of model-numbered variants seeded earlier.
let configVariantCounter = 100_000;
let imageCounter = 0;
let variantImageCounter = 0;
let optionCounter = 0;
let optionValueCounter = 0;

const toSpecs = (rows: SpecRow[] = []): Specification[] =>
  rows.map(([label, value, group], j) => ({
    id: sid('spec', ++specCounter),
    group: group ?? '',
    label,
    value,
    unit: '',
    sortOrder: j,
  }));

const modelKey = (m: SeedModel) => m.model ?? Object.values(m.config ?? {}).join(' / ');

export const seedProducts: Product[] = seedProductList.map((p, i) => {
  const unmatched = new Set(Object.keys(p.modelImages ?? {}));
  const images: ProductImage[] = (p.images ?? []).map(([file, alt], j) => ({
    id: sid('image', ++imageCounter),
    url: `/products/${file}`,
    alt,
    isPrimary: j === 0,
    sortOrder: j,
  }));
  const options: ProductOption[] = (p.options ?? []).map(([name, values], j) => ({
    id: sid('option', ++optionCounter),
    name,
    values: values.map((label, k) => ({ id: sid('optionValue', ++optionValueCounter), label, sortOrder: k })),
    sortOrder: j,
  }));
  const variants: ProductVariant[] = (p.models ?? []).map((m, j) => {
    const optionValues: Record<string, string> = {};
    for (const [optionName, label] of Object.entries(m.config ?? {})) {
      const option = options.find((o) => o.name === optionName);
      const value = option?.values.find((v) => v.label === label);
      if (!option || !value) throw new Error(`Seed ${p.slug}: unknown option value ${optionName} = ${label}`);
      optionValues[option.id] = value.id;
    }
    return {
      id: sid('variant', m.model ? ++variantCounter : ++configVariantCounter),
      modelNumber: m.model ?? '',
      name: m.name ?? '',
      isActive: true,
      optionValues,
      specifications: toSpecs(m.specs),
      images: (p.modelImages?.[modelKey(m)] ?? []).map(([file, alt], k) => {
        unmatched.delete(modelKey(m));
        return {
          id: sid('variantImage', ++variantImageCounter),
          url: `/products/models/${file}`.replace('/models/../', '/'),
          alt,
          isPrimary: k === 0,
          sortOrder: k,
        };
      }),
      sortOrder: j,
    };
  });
  if (unmatched.size > 0) throw new Error(`Seed ${p.slug}: model photos for unknown models ${[...unmatched].join(', ')}`);

  return {
    id: sid('product', i + 1),
    slug: p.slug,
    name: p.name,
    categoryId: cat(p.category),
    brandId: p.brand ? brand(p.brand) : null,
    familyId: p.family ? family(p.family) : null,
    shortDescription: p.description,
    description: '',
    applications: p.applications,
    specifications: toSpecs(p.specs),
    options,
    variants,
    images,
    featured: p.featured ?? false,
    status: p.draft ? 'draft' : 'published',
    sortOrder: i,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
  };
});

export const seedCatalogue: Catalogue = {
  categories: seedCategories,
  brands: seedBrands,
  families: seedFamilies,
  products: seedProducts,
  siteImages: [],
};
