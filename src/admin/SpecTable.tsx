import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { Specification } from '@/catalogue/types';
import type { ValidationIssue } from '@/catalogue/validation';
import { newId } from '@/catalogue/normalize';
import { btn, IssueText, TextInput } from './ui';
import { move, patchAt, removeAt } from './listOps';

interface Props {
  specs: Specification[];
  onChange: (specs: Specification[]) => void;
  /** Field path prefix used in validation issues, e.g. "specifications". */
  path: string;
  issues: Map<string, ValidationIssue>;
  /** Existing group names offered as suggestions. */
  groupSuggestions: string[];
  /** Existing labels across the catalogue, offered as suggestions to keep naming consistent. */
  labelSuggestions: string[];
  compact?: boolean;
}

export function blankSpec(group = ''): Specification {
  return { id: newId(), group, label: '', value: '', unit: '', sortOrder: 0 };
}

export function SpecTable({ specs, onChange, path, issues, groupSuggestions, labelSuggestions, compact }: Props) {
  const listId = `${path.replace(/\./g, '-')}-labels`;
  const groupListId = `${path.replace(/\./g, '-')}-groups`;

  return (
    <div>
      <datalist id={listId}>
        {labelSuggestions.map((l) => (
          <option key={l} value={l} />
        ))}
      </datalist>
      <datalist id={groupListId}>
        {groupSuggestions.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>

      {specs.length > 0 && (
        <div className="space-y-2">
          <div className={`hidden gap-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-navy-400 sm:grid ${compact ? 'sm:grid-cols-[1fr_1fr_0.5fr_auto]' : 'sm:grid-cols-[0.8fr_1fr_1fr_0.5fr_auto]'}`}>
            {!compact && <span>Group</span>}
            <span>Label</span>
            <span>Value</span>
            <span>Unit</span>
            <span className="w-24" />
          </div>
          {specs.map((s, i) => {
            const labelIssue = issues.get(`${path}.${i}.label`);
            const valueIssue = issues.get(`${path}.${i}.value`);
            return (
              <div key={s.id}>
                <div className={`grid gap-2 ${compact ? 'sm:grid-cols-[1fr_1fr_0.5fr_auto]' : 'sm:grid-cols-[0.8fr_1fr_1fr_0.5fr_auto]'}`}>
                  {!compact && (
                    <TextInput
                      value={s.group}
                      onChange={(e) => onChange(patchAt(specs, i, { group: e.target.value }))}
                      placeholder="General"
                      list={groupListId}
                      aria-label="Specification group"
                    />
                  )}
                  <TextInput
                    value={s.label}
                    onChange={(e) => onChange(patchAt(specs, i, { label: e.target.value }))}
                    placeholder="e.g. Input voltage"
                    list={listId}
                    issue={labelIssue}
                    aria-label="Specification label"
                  />
                  <TextInput
                    value={s.value}
                    onChange={(e) => onChange(patchAt(specs, i, { value: e.target.value }))}
                    placeholder="e.g. 85–265"
                    issue={valueIssue}
                    aria-label="Specification value"
                  />
                  <TextInput
                    value={s.unit}
                    onChange={(e) => onChange(patchAt(specs, i, { unit: e.target.value }))}
                    placeholder="V AC"
                    aria-label="Unit"
                  />
                  <div className="flex items-center justify-end">
                    <button type="button" className={btn.icon} onClick={() => onChange(move(specs, i, -1))} disabled={i === 0} aria-label="Move up">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button type="button" className={btn.icon} onClick={() => onChange(move(specs, i, 1))} disabled={i === specs.length - 1} aria-label="Move down">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button type="button" className={`${btn.icon} hover:!text-red-600`} onClick={() => onChange(removeAt(specs, i))} aria-label="Remove specification">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <IssueText issue={labelIssue ?? valueIssue} />
              </div>
            );
          })}
        </div>
      )}

      <button
        type="button"
        className={`${btn.ghost} mt-3 border border-dashed border-navy-200`}
        onClick={() => onChange([...specs, blankSpec(specs[specs.length - 1]?.group ?? '')])}
      >
        <Plus className="h-3.5 w-3.5" />
        Add specification
      </button>
    </div>
  );
}
