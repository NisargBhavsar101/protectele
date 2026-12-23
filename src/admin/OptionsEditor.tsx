import { useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import type { Product, ProductOption } from '@/catalogue/types';
import type { ValidationIssue } from '@/catalogue/validation';
import { newId } from '@/catalogue/normalize';
import { OPTION_PRESETS } from '@/catalogue/options';
import { btn, IssueText, Select, TextInput } from './ui';
import { move, patchAt } from './listOps';

interface Props {
  product: Product;
  onChange: (patch: Pick<Product, 'options' | 'variants'>) => void;
  issues: Map<string, ValidationIssue>;
}

const PRESET_GROUPS = [...new Set(OPTION_PRESETS.map((p) => p.group))];

function makeOption(name: string, values: string[]): ProductOption {
  return {
    id: newId(),
    name,
    values: values.map((label, i) => ({ id: newId(), label, sortOrder: i })),
    sortOrder: 0,
  };
}

/** Split "NPN, PNP" or "NPN; PNP" into separate values. */
function splitValues(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Defines a product's configuration axes (Output type, Contact, Wiring, Size …).
 * Defining an option does not make any combination available — only variants do.
 */
export function OptionsEditor({ product, onChange, issues }: Props) {
  const { options, variants } = product;
  const [newValue, setNewValue] = useState<Record<string, string>>({});

  const usage = (optionId: string, valueId?: string) =>
    variants.filter((v) => (valueId ? v.optionValues[optionId] === valueId : Boolean(v.optionValues[optionId]))).length;

  const setOptions = (next: ProductOption[]) => onChange({ options: next, variants });

  /** Remove selections from variants when an option or a value is deleted. */
  const stripSelections = (optionId: string, valueId?: string) =>
    variants.map((v) => {
      if (!(optionId in v.optionValues) || (valueId && v.optionValues[optionId] !== valueId)) return v;
      const optionValues = { ...v.optionValues };
      delete optionValues[optionId];
      return { ...v, optionValues };
    });

  const addOption = (presetName: string) => {
    if (presetName === '__custom') {
      setOptions([...options, makeOption('', [])]);
      return;
    }
    const preset = OPTION_PRESETS.find((p) => p.name === presetName);
    if (preset) setOptions([...options, makeOption(preset.name, preset.values)]);
  };

  const addValues = (i: number) => {
    const o = options[i];
    const labels = splitValues(newValue[o.id] ?? '');
    if (labels.length === 0) return;
    const existing = new Set(o.values.map((v) => v.label.toLowerCase()));
    const fresh = labels.filter((l) => !existing.has(l.toLowerCase()));
    setOptions(
      patchAt(options, i, {
        values: [...o.values, ...fresh.map((label, k) => ({ id: newId(), label, sortOrder: o.values.length + k }))],
      })
    );
    setNewValue((m) => ({ ...m, [o.id]: '' }));
  };

  const existingNames = new Set(options.map((o) => o.name.toLowerCase()));

  return (
    <div>
      <datalist id="option-name-presets">
        {OPTION_PRESETS.map((p) => (
          <option key={p.name} value={p.name} />
        ))}
      </datalist>

      {options.length === 0 ? (
        <p className="rounded-xl border border-dashed border-navy-200 px-4 py-5 text-center text-sm text-navy-500">
          No options. Add options when one product comes in several configurations — e.g. a sensor in
          NPN / PNP, NO / NC, 2-wire / 3-wire and several sizes.
        </p>
      ) : (
        <ul className="space-y-3">
          {options.map((o, i) => {
            const nameIssue = issues.get(`options.${i}.name`);
            const valuesIssue = issues.get(`options.${i}.values`);
            const used = usage(o.id);
            return (
              <li key={o.id} className="rounded-xl border border-navy-100 p-3">
                <div className="flex flex-wrap items-start gap-2">
                  <div className="min-w-[10rem] flex-1">
                    <TextInput
                      value={o.name}
                      onChange={(e) => setOptions(patchAt(options, i, { name: e.target.value }))}
                      placeholder="Option name, e.g. Output type"
                      list="option-name-presets"
                      aria-label="Option name"
                      issue={nameIssue}
                      className="font-semibold"
                    />
                  </div>
                  <span className="pt-2 text-xs text-navy-400">
                    {used === 0 ? 'Not used by any variant' : `Used by ${used} variant${used > 1 ? 's' : ''}`}
                  </span>
                  <div className="flex">
                    <button type="button" className={btn.icon} disabled={i === 0} onClick={() => setOptions(move(options, i, -1))} aria-label="Move option up">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" className={btn.icon} disabled={i === options.length - 1} onClick={() => setOptions(move(options, i, 1))} aria-label="Move option down">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      className={`${btn.icon} hover:!text-red-600`}
                      title={used ? `Removing clears it from ${used} variant(s)` : 'Remove option'}
                      onClick={() => onChange({ options: options.filter((x) => x.id !== o.id), variants: stripSelections(o.id) })}
                      aria-label={`Remove option ${o.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  {o.values.map((v, j) => {
                    const valueIssue = issues.get(`options.${i}.values.${j}`);
                    const n = usage(o.id, v.id);
                    return (
                      <span
                        key={v.id}
                        className={`inline-flex items-center rounded-full border pl-1 pr-0.5 ${
                          valueIssue ? 'border-red-300 bg-red-50' : n ? 'border-accent-200 bg-accent-50/60' : 'border-navy-200 bg-white'
                        }`}
                        title={valueIssue?.message ?? (n ? `Used by ${n} variant(s)` : 'Not used by any variant yet')}
                      >
                        <input
                          value={v.label}
                          onChange={(e) =>
                            setOptions(patchAt(options, i, { values: patchAt(o.values, j, { label: e.target.value }) }))
                          }
                          size={Math.max(3, v.label.length + 1)}
                          className="bg-transparent px-1.5 py-0.5 text-xs font-medium text-navy-800 focus:outline-none"
                          aria-label={`${o.name || 'Option'} value`}
                        />
                        {n > 0 && <span className="px-1 text-[11px] tabular-nums text-accent-700">{n}</span>}
                        <button
                          type="button"
                          onClick={() =>
                            onChange({
                              options: patchAt(options, i, { values: o.values.filter((x) => x.id !== v.id) }),
                              variants: stripSelections(o.id, v.id),
                            })
                          }
                          className="rounded-full p-0.5 text-navy-400 hover:bg-navy-100 hover:text-red-600"
                          aria-label={`Remove value ${v.label}`}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })}
                  <span className="inline-flex items-center gap-1">
                    <input
                      value={newValue[o.id] ?? ''}
                      onChange={(e) => setNewValue((m) => ({ ...m, [o.id]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addValues(i);
                        }
                      }}
                      onBlur={() => addValues(i)}
                      placeholder={o.values.length ? 'Add value…' : 'Values, comma separated'}
                      className="w-40 rounded-full border border-dashed border-navy-200 px-2.5 py-0.5 text-xs focus:border-accent-400 focus:outline-none"
                      aria-label={`Add value to ${o.name || 'option'}`}
                    />
                  </span>
                </div>
                <IssueText issue={nameIssue ?? valuesIssue} />
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Plus className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-navy-500" />
          <Select
            value=""
            onChange={(e) => {
              addOption(e.target.value);
              e.target.value = '';
            }}
            className="!w-auto !py-1.5 pl-8 text-xs font-semibold"
            aria-label="Add option"
          >
            <option value="">Add option…</option>
            {PRESET_GROUPS.map((g) => (
              <optgroup key={g} label={g}>
                {OPTION_PRESETS.filter((p) => p.group === g).map((p) => (
                  <option key={p.name} value={p.name} disabled={existingNames.has(p.name.toLowerCase())}>
                    {p.name}
                    {p.values.length ? ` (${p.values.join(', ')})` : ''}
                  </option>
                ))}
              </optgroup>
            ))}
            <option value="__custom">Custom option…</option>
          </Select>
        </div>
        <p className="text-xs text-navy-400">Presets are starting points — rename or edit their values freely.</p>
      </div>
    </div>
  );
}
