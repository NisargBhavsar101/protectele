import { cloneElement, isValidElement, useEffect, useId, useState } from 'react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { AlertCircle, AlertTriangle } from 'lucide-react';
import type { ValidationIssue } from '@/catalogue/validation';

export const inputBase =
  'w-full rounded-lg border bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-navy-400 transition-colors focus:outline-none focus:ring-2';

export function inputCls(issue?: ValidationIssue) {
  if (issue?.level === 'error') return `${inputBase} border-red-300 focus:border-red-400 focus:ring-red-100`;
  if (issue?.level === 'warning') return `${inputBase} border-amber-300 focus:border-amber-400 focus:ring-amber-100`;
  return `${inputBase} border-navy-200 focus:border-accent-400 focus:ring-accent-100`;
}

export function IssueText({ issue }: { issue?: ValidationIssue }) {
  if (!issue) return null;
  const Icon = issue.level === 'error' ? AlertCircle : AlertTriangle;
  return (
    <p className={`mt-1 flex items-start gap-1 text-xs ${issue.level === 'error' ? 'text-red-600' : 'text-amber-700'}`}>
      <Icon className="mt-px h-3.5 w-3.5 shrink-0" />
      {issue.message}
    </p>
  );
}

interface FieldProps {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: ReactNode;
  issue?: ValidationIssue;
  children: ReactNode;
  className?: string;
}

export function Field({ label, htmlFor, required, hint, issue, children, className = '' }: FieldProps) {
  const autoId = useId();
  // Tie the label to a lone input/select/textarea child that has no id of its own.
  const control =
    !htmlFor && isValidElement<{ id?: string }>(children) && !children.props.id && [TextInput, TextArea, Select, 'input', 'select', 'textarea'].includes(children.type as never)
      ? cloneElement(children, { id: autoId })
      : null;
  return (
    <div className={className}>
      <label htmlFor={htmlFor ?? (control ? autoId : undefined)} className="mb-1 block text-xs font-semibold uppercase tracking-wide text-navy-600">
        {label}
        {required && <span className="ml-0.5 text-red-600" aria-hidden="true">*</span>}
      </label>
      {control ?? children}
      {issue ? <IssueText issue={issue} /> : hint && <p className="mt-1 text-xs text-navy-400">{hint}</p>}
    </div>
  );
}

export function TextInput({ issue, ...props }: InputHTMLAttributes<HTMLInputElement> & { issue?: ValidationIssue }) {
  return <input {...props} className={`${inputCls(issue)} ${props.className ?? ''}`} aria-invalid={issue?.level === 'error'} />;
}

export function TextArea({ issue, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement> & { issue?: ValidationIssue }) {
  return <textarea {...props} className={`${inputCls(issue)} ${props.className ?? ''}`} aria-invalid={issue?.level === 'error'} />;
}

export function Select({ issue, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { issue?: ValidationIssue }) {
  return <select {...props} className={`${inputCls(issue)} ${props.className ?? ''}`} aria-invalid={issue?.level === 'error'} />;
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-navy-700">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative h-5 w-9 rounded-full transition-colors ${checked ? 'bg-accent-500' : 'bg-navy-200'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`}
        />
      </button>
      {label}
    </label>
  );
}

export function Section({ title, description, action, children }: { title: string; description?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-navy-100 bg-white p-5 shadow-card sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-base font-bold text-navy-900">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-navy-500">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const btn = {
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent-500 px-4 py-2 text-sm font-semibold text-white transition-all hover:bg-accent-600 active:scale-95 disabled:cursor-not-allowed disabled:opacity-60',
  secondary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-navy-200 bg-white px-4 py-2 text-sm font-semibold text-navy-700 transition-all hover:border-accent-300 hover:text-accent-600 disabled:opacity-60',
  ghost:
    'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-navy-600 transition-colors hover:bg-navy-50 hover:text-navy-900 disabled:opacity-40',
  danger:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-sm font-semibold text-red-600 transition-all hover:bg-red-50 disabled:opacity-60',
  icon:
    'inline-flex h-8 w-8 items-center justify-center rounded-lg text-navy-400 transition-colors hover:bg-navy-50 hover:text-navy-800 disabled:opacity-30 disabled:hover:bg-transparent',
};

/** Index issues by field path for quick lookup. Errors win over warnings. */
export function issueMap(issues: ValidationIssue[]): Map<string, ValidationIssue> {
  const m = new Map<string, ValidationIssue>();
  for (const i of issues) {
    const existing = m.get(i.field);
    if (!existing || (existing.level === 'warning' && i.level === 'error')) m.set(i.field, i);
  }
  return m;
}

/** Inline two-step confirmation: first click arms, second click confirms. */
export function ConfirmButton({
  onConfirm,
  label,
  confirmLabel = 'Confirm delete',
  disabled,
  className = btn.danger,
  icon,
}: {
  onConfirm: () => void;
  label: ReactNode;
  confirmLabel?: string;
  disabled?: boolean;
  className?: string;
  icon?: ReactNode;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => {
        if (armed) {
          setArmed(false);
          onConfirm();
        } else {
          setArmed(true);
        }
      }}
      className={armed ? `${className} !bg-red-600 !text-white !border-red-600` : className}
    >
      {icon}
      {armed ? confirmLabel : label}
    </button>
  );
}
