import { useEffect, useMemo, useState } from 'react';
import { Camera, CheckCircle2, RotateCcw, Send } from 'lucide-react';
import type { Product, ProductVariant, Specification } from '@/catalogue/types';
import {
  isValueAvailable, matchesSelection, selectValue, usedOptions, variantConfig, variantSummary, type Selection,
} from '@/catalogue/options';
import { CatalogueImage } from './CatalogueImage';
import { AddToEnquiryButton } from './AddToEnquiryButton';

const formatValue = (s: Specification) => (s.unit ? `${s.value} ${s.unit}` : s.value);

interface Props {
  product: Product;
  /** Preselected option values, e.g. carried over from the website filters. */
  initialSelection?: Selection;
  onEnquire: (variant?: ProductVariant) => void;
  /** Model whose photos the gallery is showing. */
  focusedId?: string;
  /** Called when the visitor narrows the choice to one model or clicks a model photo. */
  onFocus?: (variant: ProductVariant | undefined) => void;
}

/**
 * Model / configuration chooser. Choices are derived from the variants that
 * exist, so a visitor can never pick a combination that isn't offered —
 * unavailable values are shown greyed out with a hint, and picking one drops
 * the conflicting earlier choices.
 */
export function VariantPicker({ product, initialSelection, onEnquire, focusedId, onFocus }: Props) {
  const variants = useMemo(() => product.variants.filter((v) => v.isActive), [product.variants]);
  const options = useMemo(() => usedOptions(product, variants), [product, variants]);
  const [sel, setSel] = useState<Selection>(() => {
    // Keep only the preselected values that some real variant satisfies.
    const start: Selection = {};
    for (const [o, v] of Object.entries(initialSelection ?? {})) {
      if (variants.some((x) => matchesSelection(x, { ...start, [o]: v }))) start[o] = v;
    }
    return start;
  });

  const matching = variants.filter((v) => matchesSelection(v, sel));
  const single = Object.keys(sel).length > 0 && matching.length === 1 ? matching[0] : undefined;

  // Narrowing the choice to one model shows that model's photos.
  useEffect(() => {
    if (single) onFocus?.(single);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to the chosen model only
  }, [single?.id]);

  if (variants.length === 0) return null;

  const hasModels = variants.some((v) => v.modelNumber);
  const hasNames = variants.some((v) => v.name);
  const specLabels = [...new Set(variants.flatMap((v) => v.specifications.map((s) => s.label)))];
  // The chooser earns its place with 2+ options or a long list; otherwise the table says it all.
  const showChooser = options.length >= 2 || (options.length === 1 && variants.length > 6);
  const noun = hasModels ? 'model' : 'configuration';
  const hasPhotos = variants.some((v) => v.images.length > 0);

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-accent-600">
          Available {noun}s
          <span className="ml-2 font-normal normal-case tracking-normal text-navy-400">
            {matching.length === variants.length ? variants.length : `${matching.length} of ${variants.length}`}
          </span>
        </h3>
        {Object.keys(sel).length > 0 && (
          <button
            type="button"
            onClick={() => setSel({})}
            className="inline-flex items-center gap-1 text-xs font-semibold text-navy-500 hover:text-accent-600"
          >
            <RotateCcw className="h-3 w-3" />
            Clear choices
          </button>
        )}
      </div>

      {showChooser && (
        <div className="mt-3 space-y-3 rounded-xl border border-navy-100 bg-navy-50/40 p-4">
          {options.map((o) => (
            <div key={o.id} role="group" aria-label={o.name}>
              <p className="mb-1.5 text-xs font-semibold text-navy-600">{o.name}</p>
              <div className="flex flex-wrap gap-1.5">
                {o.values.map((val) => {
                  const selected = sel[o.id] === val.id;
                  const available = isValueAvailable(variants, sel, o.id, val.id);
                  return (
                    <button
                      key={val.id}
                      type="button"
                      onClick={() => setSel(selectValue(variants, sel, o.id, val.id))}
                      aria-pressed={selected}
                      title={available ? undefined : `Not offered with your other choices — selecting it clears them`}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition-all ${
                        selected
                          ? 'border-navy-900 bg-navy-900 text-white shadow-card'
                          : available
                            ? 'border-navy-200 bg-white text-navy-700 hover:border-accent-400 hover:text-accent-700'
                            : 'border-dashed border-navy-200 bg-transparent text-navy-300 line-through decoration-navy-300 hover:text-navy-500'
                      }`}
                    >
                      {val.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {single && (
            <div className="flex flex-col gap-3 rounded-lg border border-green-200 bg-white p-3 sm:flex-row sm:items-center">
              <CheckCircle2 className="hidden h-5 w-5 shrink-0 text-green-600 sm:block" />
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-semibold text-navy-900">
                  {single.modelNumber ? <span className="font-mono">{single.modelNumber}</span> : 'Available'}
                  {single.name && <span className="font-normal text-navy-600"> — {single.name}</span>}
                </p>
                <p className="text-xs text-navy-500">
                  {variantSummary(product, single)}
                  {!single.modelNumber && ' · part number confirmed on enquiry'}
                </p>
              </div>
              <div className="flex gap-2">
                <AddToEnquiryButton
                  target={{ kind: 'model', productId: product.id, variantId: single.id }}
                  name={single.modelNumber || variantSummary(product, single) || product.name}
                  compact
                  className="px-3 py-2.5"
                />
                <button
                  type="button"
                  onClick={() => onEnquire(single)}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent-500 px-4 py-2.5 text-xs font-semibold text-white hover:bg-accent-600"
                >
                  <Send className="h-3.5 w-3.5" />
                  Enquire for this
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-3 max-h-[26rem] overflow-auto rounded-xl border border-navy-100 scrollbar-thin">
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 z-10 bg-navy-50 text-xs font-semibold uppercase tracking-wide text-navy-600">
            <tr>
              {hasPhotos && <th className="w-14 px-3 py-2.5"><span className="sr-only">Photo</span></th>}
              {hasModels && <th className="px-4 py-2.5">Model no.</th>}
              {options.map((o) => (
                <th key={o.id} className="whitespace-nowrap px-4 py-2.5">{o.name}</th>
              ))}
              {hasNames && <th className="px-4 py-2.5">Variant</th>}
              {specLabels.map((l) => (
                <th key={l} className="whitespace-nowrap px-4 py-2.5">{l}</th>
              ))}
              <th className="sticky right-0 bg-navy-50 px-3 py-2.5"><span className="sr-only">Enquire</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-navy-100">
            {matching.map((v) => {
              const config = new Map(variantConfig(product, v).map((c) => [c.option.id, c.value.label]));
              return (
                <tr
                  key={v.id}
                  className={single?.id === v.id ? 'bg-green-50/60' : focusedId === v.id ? 'bg-accent-50/50' : undefined}
                >
                  {hasPhotos && (
                    <td className="px-3 py-1.5">
                      {v.images[0] ? (
                        <button
                          type="button"
                          onClick={() => onFocus?.(focusedId === v.id ? undefined : v)}
                          aria-pressed={focusedId === v.id}
                          aria-label={`Show photos of ${v.modelNumber || variantSummary(product, v) || 'this model'}`}
                          className={`relative block h-11 w-11 overflow-hidden rounded-md border bg-white p-0.5 transition-all ${
                            focusedId === v.id ? 'border-accent-500 ring-2 ring-accent-200' : 'border-navy-100 hover:border-accent-300'
                          }`}
                        >
                          <CatalogueImage src={v.images[0].url} alt="" className="h-full w-full object-contain" />
                          {v.images.length > 1 && (
                            <span className="absolute bottom-0 right-0 rounded-tl bg-navy-900/75 px-1 text-[11px] font-bold text-white">
                              {v.images.length}
                            </span>
                          )}
                        </button>
                      ) : (
                        <span className="flex h-11 w-11 items-center justify-center text-navy-200" title="No photo of this model yet">
                          <Camera className="h-4 w-4" aria-hidden />
                        </span>
                      )}
                    </td>
                  )}
                  {hasModels && (
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono font-semibold text-navy-900">
                      {v.modelNumber || <span className="font-sans text-xs font-normal text-navy-400">On request</span>}
                    </td>
                  )}
                  {options.map((o) => (
                    <td key={o.id} className="whitespace-nowrap px-4 py-2.5 text-navy-700">
                      {config.get(o.id) ?? <span className="text-navy-300">—</span>}
                    </td>
                  ))}
                  {hasNames && <td className="px-4 py-2.5 text-navy-700">{v.name}</td>}
                  {specLabels.map((l) => {
                    const s = v.specifications.find((x) => x.label === l);
                    return (
                      <td key={l} className="whitespace-nowrap px-4 py-2.5 text-navy-700">
                        {s ? formatValue(s) : '—'}
                      </td>
                    );
                  })}
                  <td className="sticky right-0 bg-white/95 px-3 py-2.5 text-right shadow-[-10px_0_12px_-10px_rgba(11,31,58,0.25)] backdrop-blur-sm">
                    <div className="flex items-center justify-end gap-1.5">
                      <AddToEnquiryButton
                        target={{ kind: 'model', productId: product.id, variantId: v.id }}
                        name={v.modelNumber || variantSummary(product, v) || v.name || product.name}
                        compact
                        className="px-2 py-2"
                      />
                      <button
                        onClick={() => onEnquire(v)}
                        type="button"
                        className="whitespace-nowrap rounded-md bg-accent-50 px-3 py-2 text-xs font-semibold text-accent-700 hover:bg-accent-100"
                      >
                        Enquire
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {options.length > 0 && (
        <p className="mt-2 text-xs text-navy-400">
          Only the combinations listed are offered. Need something else? Send an enquiry and we'll check with the manufacturer.
        </p>
      )}
    </div>
  );
}
