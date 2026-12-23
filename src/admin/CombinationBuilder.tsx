import { useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import type { Product, ProductVariant } from '@/catalogue/types';
import { combinations, configKey, type Selection } from '@/catalogue/options';
import { newId } from '@/catalogue/normalize';
import { btn } from './ui';

const MAX_COMBINATIONS = 200;

interface Props {
  product: Product;
  onAdd: (variants: ProductVariant[]) => void;
  onClose: () => void;
}

const asVariant = (optionValues: Selection): ProductVariant => ({
  id: newId(),
  modelNumber: '',
  name: '',
  isActive: true,
  optionValues,
  specifications: [],
  images: [],
  sortOrder: 0,
});

/**
 * Bulk-add variants: pick values per option, then untick every combination
 * that isn't actually made/stocked. Nothing is added implicitly.
 */
export function CombinationBuilder({ product, onAdd, onClose }: Props) {
  const [chosen, setChosen] = useState<Record<string, string[]>>({});
  const [excluded, setExcluded] = useState<Set<string>>(new Set());

  const existing = useMemo(() => new Set(product.variants.map(configKey)), [product.variants]);

  const combos = useMemo(
    () =>
      combinations(
        product.options.map((o) => ({
          optionId: o.id,
          // Keep option value order regardless of click order.
          valueIds: o.values.filter((v) => chosen[o.id]?.includes(v.id)).map((v) => v.id),
        }))
      ),
    [product.options, chosen]
  );
  const tooMany = combos.length > MAX_COMBINATIONS;

  const rows = tooMany
    ? []
    : combos.map((sel) => {
        const key = configKey(asVariant(sel));
        return { sel, key, exists: existing.has(key) };
      });
  const toAdd = rows.filter((r) => !r.exists && !excluded.has(r.key));

  const label = (sel: Selection) =>
    product.options
      .filter((o) => sel[o.id])
      .map((o) => o.values.find((v) => v.id === sel[o.id])?.label)
      .join(' · ');

  const toggleValue = (optionId: string, valueId: string) =>
    setChosen((c) => {
      const cur = c[optionId] ?? [];
      return { ...c, [optionId]: cur.includes(valueId) ? cur.filter((x) => x !== valueId) : [...cur, valueId] };
    });

  const toggleCombo = (key: string) =>
    setExcluded((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className="mb-4 rounded-xl border border-accent-200 bg-accent-50/30 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h4 className="text-sm font-bold text-navy-900">Add combinations</h4>
          <p className="mt-0.5 text-xs text-navy-500">
            1. Pick values for each option. 2. Untick every combination that isn't made or stocked. 3. Add. Model numbers
            can be filled in afterwards.
          </p>
        </div>
        <button type="button" className={btn.icon} onClick={onClose} aria-label="Close combination builder">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3 space-y-2">
        {product.options.map((o) => (
          <div key={o.id} className="flex flex-wrap items-center gap-1.5">
            <span className="w-28 shrink-0 text-xs font-semibold text-navy-600">{o.name || 'Untitled'}</span>
            {o.values.map((v) => {
              const on = chosen[o.id]?.includes(v.id) ?? false;
              return (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => toggleValue(o.id, v.id)}
                  aria-pressed={on}
                  className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors ${
                    on ? 'border-accent-500 bg-accent-500 text-white' : 'border-navy-200 bg-white text-navy-700 hover:border-accent-300'
                  }`}
                >
                  {v.label}
                </button>
              );
            })}
            {!chosen[o.id]?.length && <span className="text-[11px] text-navy-400">not set</span>}
          </div>
        ))}
      </div>

      {tooMany ? (
        <p className="mt-3 text-xs font-medium text-amber-700">
          {combos.length} combinations — pick fewer values (max {MAX_COMBINATIONS} at a time).
        </p>
      ) : (
        rows.length > 0 && (
          <div className="mt-3">
            <div className="mb-1.5 flex items-center justify-between text-xs text-navy-500">
              <span>
                {rows.length} combination{rows.length > 1 ? 's' : ''} — untick the ones that don't exist
              </span>
              <span className="flex gap-2">
                <button type="button" className="font-semibold text-accent-700 hover:underline" onClick={() => setExcluded(new Set())}>
                  Tick all
                </button>
                <button
                  type="button"
                  className="font-semibold text-accent-700 hover:underline"
                  onClick={() => setExcluded(new Set(rows.map((r) => r.key)))}
                >
                  Untick all
                </button>
              </span>
            </div>
            <ul className="grid max-h-64 gap-1 overflow-y-auto rounded-lg border border-navy-100 bg-white p-2 scrollbar-thin sm:grid-cols-2">
              {rows.map((r) => (
                <li key={r.key}>
                  <label
                    className={`flex items-center gap-2 rounded px-2 py-1 text-xs ${
                      r.exists ? 'cursor-not-allowed text-navy-400' : 'cursor-pointer text-navy-800 hover:bg-navy-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      disabled={r.exists}
                      checked={!r.exists && !excluded.has(r.key)}
                      onChange={() => toggleCombo(r.key)}
                      className="accent-accent-500"
                    />
                    <span className="flex-1">{label(r.sel)}</span>
                    {r.exists && (
                      <span className="inline-flex items-center gap-0.5 text-[11px]">
                        <Check className="h-3 w-3" /> already added
                      </span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
          </div>
        )
      )}

      <div className="mt-3 flex justify-end">
        <button
          type="button"
          className={btn.primary}
          disabled={toAdd.length === 0}
          onClick={() => {
            onAdd(toAdd.map((r) => asVariant(r.sel)));
            onClose();
          }}
        >
          <Plus className="h-4 w-4" />
          Add {toAdd.length || ''} variant{toAdd.length === 1 ? '' : 's'}
        </button>
      </div>
    </div>
  );
}
