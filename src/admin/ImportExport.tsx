import { useMemo, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Download, FileSpreadsheet, FileUp, Loader2, Plus, RefreshCw, Upload, X,
} from 'lucide-react';
import { useCatalogue, type BulkResult } from '@/context/CatalogueContext';
import { exportSheets, neededTaxonomy, planImport, templateSheets, type ImportItem, type ImportPlan } from '@/catalogue/bulk';
import { datedName, downloadSpreadsheet, readSpreadsheet, SPREADSHEET_ACCEPT, type SpreadsheetFormat } from '@/lib/spreadsheet';
import { btn, Section, Select } from './ui';

type Filter = 'all' | 'errors' | 'create' | 'update' | 'unchanged';

const ACTION_STYLE: Record<ImportItem['action'], { label: string; cls: string }> = {
  create: { label: 'New', cls: 'bg-green-50 text-green-700' },
  update: { label: 'Update', cls: 'bg-accent-50 text-accent-700' },
  unchanged: { label: 'No change', cls: 'bg-navy-50 text-navy-500' },
};

export function ImportExport() {
  const { catalogue, importProducts, refresh, mode } = useCatalogue();
  const [exportCategory, setExportCategory] = useState('all');
  const [fileName, setFileName] = useState('');
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [progress, setProgress] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const exportList = useMemo(
    () => catalogue.products.filter((p) => exportCategory === 'all' || p.categoryId === exportCategory),
    [catalogue.products, exportCategory]
  );

  const doExport = (format: SpreadsheetFormat) => {
    const cat = catalogue.categories.find((c) => c.id === exportCategory);
    downloadSpreadsheet(format, datedName(cat ? `protect-products-${cat.slug}` : 'protect-products'), exportSheets(exportList, catalogue));
  };

  const load = async (file: File) => {
    setReadError(null);
    setPlan(null);
    setResult(null);
    setFilter('all');
    setFileName(file.name);
    setReading(true);
    try {
      const rows = await readSpreadsheet(file, 'Products');
      setPlan(planImport(rows, catalogue));
    } catch (e) {
      setReadError(e instanceof Error ? e.message : 'Could not read this file.');
    } finally {
      setReading(false);
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer.files[0];
    if (f) void load(f);
  };

  const clear = () => {
    setPlan(null);
    setFileName('');
    setReadError(null);
    setResult(null);
    if (input.current) input.current.value = '';
  };

  const ready = plan ? plan.items.filter((i) => i.errors.length === 0 && i.action !== 'unchanged') : [];
  const withErrors = plan ? plan.items.filter((i) => i.errors.length > 0) : [];
  const taxonomy = plan ? neededTaxonomy(plan, ready) : null;
  const newDrafts = ready.filter((i) => i.action === 'create' && i.product.status === 'draft').length;

  const counts = plan && {
    all: plan.items.length,
    errors: withErrors.length,
    create: plan.items.filter((i) => i.action === 'create').length,
    update: plan.items.filter((i) => i.action === 'update').length,
    unchanged: plan.items.filter((i) => i.action === 'unchanged').length,
  };

  const shown = plan
    ? plan.items.filter((i) => (filter === 'all' ? true : filter === 'errors' ? i.errors.length > 0 : i.action === filter))
    : [];

  const apply = async () => {
    if (!plan || !taxonomy || ready.length === 0) return;
    setProgress('Preparing…');
    setResult(null);
    try {
      const res = await importProducts(
        taxonomy,
        ready.map((i) => i.product),
        (done, total) => setProgress(`Saving ${done} of ${total}…`)
      );
      setResult(res);
      setPlan(null);
    } catch (e) {
      setResult({ saved: 0, failed: [{ name: 'Import', message: e instanceof Error ? e.message : 'Unknown error' }] });
      await refresh();
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title="Export products"
          description="Download the catalogue as a spreadsheet: one row per model, with specifications, images and options. Edit it and import it back."
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <Select value={exportCategory} onChange={(e) => setExportCategory(e.target.value)} aria-label="Category to export" className="sm:!w-56">
              <option value="all">All categories ({catalogue.products.length})</option>
              {catalogue.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({catalogue.products.filter((p) => p.categoryId === c.id).length})
                </option>
              ))}
            </Select>
            <div className="flex gap-2">
              <button type="button" className={btn.primary} onClick={() => doExport('xlsx')} disabled={exportList.length === 0}>
                <FileSpreadsheet className="h-4 w-4" />
                Excel
              </button>
              <button type="button" className={btn.secondary} onClick={() => doExport('csv')} disabled={exportList.length === 0}>
                <Download className="h-4 w-4" />
                CSV
              </button>
            </div>
          </div>
          <p className="mt-3 text-xs text-navy-400">
            Tip: to export only some products, tick them in the Products tab and use Excel / CSV in the selection bar.
          </p>
        </Section>

        <Section
          title="Import template"
          description="Start from a blank sheet with worked examples and an Instructions tab explaining every column."
        >
          <div className="flex gap-2">
            <button type="button" className={btn.secondary} onClick={() => downloadSpreadsheet('xlsx', 'protect-import-template', templateSheets())}>
              <FileSpreadsheet className="h-4 w-4" />
              Excel template
            </button>
            <button type="button" className={btn.secondary} onClick={() => downloadSpreadsheet('csv', 'protect-import-template', templateSheets())}>
              <Download className="h-4 w-4" />
              CSV template
            </button>
          </div>
          <ul className="mt-4 space-y-1 text-xs text-navy-500">
            <li>• Products are matched by <strong>Slug</strong>; matches are updated, others are created.</li>
            <li>• Columns you delete from the sheet keep their current values.</li>
            <li>• Missing categories, brands and families are created for you.</li>
            <li>• Products not in the file are never changed or deleted.</li>
          </ul>
        </Section>
      </div>

      <Section
        title="Import products"
        description="Upload a .xlsx or .csv file. You will see every change and problem before anything is saved."
        action={
          plan || readError ? (
            <button type="button" className={btn.ghost} onClick={clear}>
              <X className="h-3.5 w-3.5" />
              Clear
            </button>
          ) : undefined
        }
      >
        {result && (
          <div className={`mb-4 rounded-xl px-4 py-3 text-sm ${result.failed.length ? 'bg-amber-50 text-amber-900' : 'bg-green-50 text-green-800'}`}>
            <p className="flex items-center gap-2 font-semibold">
              {result.failed.length ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              {result.saved} product{result.saved === 1 ? '' : 's'} imported
              {result.failed.length ? `, ${result.failed.length} failed` : ''}.
              {mode === 'supabase' && result.saved > 0 && ' The website is already updated.'}
            </p>
            {result.failed.length > 0 && (
              <ul className="mt-2 space-y-0.5 text-xs">
                {result.failed.map((f, i) => (
                  <li key={i}>
                    <strong>{f.name}:</strong> {f.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {!plan && (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-12 text-center transition-colors ${
              dragging ? 'border-accent-400 bg-accent-50' : 'border-navy-200 bg-navy-50/40 hover:border-accent-300 hover:bg-accent-50/40'
            }`}
          >
            {reading ? (
              <Loader2 className="h-8 w-8 animate-spin text-accent-500" />
            ) : (
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-card">
                <FileUp className="h-6 w-6 text-accent-500" />
              </span>
            )}
            <span className="mt-3 font-semibold text-navy-900">{reading ? `Reading ${fileName}…` : 'Drop a spreadsheet here or click to choose'}</span>
            <span className="mt-1 text-xs text-navy-500">Excel (.xlsx) or CSV · up to 10 MB</span>
            <input
              ref={input}
              type="file"
              accept={SPREADSHEET_ACCEPT}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void load(f);
              }}
            />
          </label>
        )}

        {readError && (
          <p className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            {readError}
          </p>
        )}

        {plan && counts && (
          <div>
            <p className="mb-4 flex items-center gap-2 text-sm text-navy-600">
              <FileSpreadsheet className="h-4 w-4 text-navy-400" />
              <span className="font-semibold text-navy-900">{fileName}</span>
              <button type="button" className={btn.ghost} onClick={() => input.current?.click()}>
                <RefreshCw className="h-3.5 w-3.5" />
                Choose another file
              </button>
              <input
                ref={input}
                type="file"
                accept={SPREADSHEET_ACCEPT}
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void load(f);
                }}
              />
            </p>

            {plan.fileErrors.length > 0 ? (
              <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
                <p className="flex items-center gap-2 font-semibold">
                  <AlertCircle className="h-4 w-4" />
                  This file can't be imported
                </p>
                <ul className="mt-1 list-disc pl-6">
                  {plan.fileErrors.map((e) => (
                    <li key={e}>{e}</li>
                  ))}
                </ul>
              </div>
            ) : (
              <>
                {/* Summary filters */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {(
                    [
                      ['all', 'In file', counts.all, 'text-navy-900'],
                      ['create', 'New', counts.create, 'text-green-700'],
                      ['update', 'Updated', counts.update, 'text-accent-700'],
                      ['unchanged', 'No change', counts.unchanged, 'text-navy-500'],
                      ['errors', 'Problems', counts.errors, counts.errors ? 'text-red-600' : 'text-navy-300'],
                    ] as const
                  ).map(([id, label, n, tone]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setFilter(id)}
                      aria-pressed={filter === id}
                      className={`rounded-xl border px-3 py-2 text-left transition-colors ${
                        filter === id ? 'border-navy-900 bg-navy-900/[0.03] ring-1 ring-navy-900' : 'border-navy-100 hover:border-navy-300'
                      }`}
                    >
                      <span className="block text-[11px] font-semibold uppercase tracking-wide text-navy-500">{label}</span>
                      <span className={`font-display text-xl font-bold tabular-nums ${tone}`}>{n}</span>
                    </button>
                  ))}
                </div>

                {/* Notes */}
                <div className="mt-4 space-y-2 text-sm">
                  {taxonomy && taxonomy.categories.length + taxonomy.brands.length + taxonomy.families.length > 0 && (
                    <div className="flex items-start gap-2 rounded-lg bg-accent-50 px-3 py-2 text-accent-900">
                      <Plus className="mt-0.5 h-4 w-4 shrink-0" />
                      <p>
                        Will also create{' '}
                        {[
                          taxonomy.categories.length && `categories: ${taxonomy.categories.map((c) => c.name).join(', ')}`,
                          taxonomy.brands.length && `brands: ${taxonomy.brands.map((b) => b.name).join(', ')}`,
                          taxonomy.families.length && `families: ${taxonomy.families.map((f) => f.name).join(', ')}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        . Check the spelling — a typo creates a new entry.
                      </p>
                    </div>
                  )}
                  {newDrafts > 0 && (
                    <p className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-900">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      {newDrafts} new product{newDrafts === 1 ? ' is a draft' : 's are drafts'} and won't show on the website until published. Set
                      the Status column to "published" to show them straight away.
                    </p>
                  )}
                  {plan.ignoredColumns.length > 0 && (
                    <p className="text-xs text-navy-500">
                      Ignored unrecognised columns: {plan.ignoredColumns.map((c) => `"${c}"`).join(', ')}.
                    </p>
                  )}
                </div>

                {/* Items */}
                <div className="mt-4 max-h-[60vh] overflow-auto rounded-xl border border-navy-100">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="sticky top-0 z-10 border-b border-navy-100 bg-navy-50 text-xs font-semibold uppercase tracking-wide text-navy-500">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Product</th>
                        <th className="px-3 py-2">Result</th>
                        <th className="px-3 py-2">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-navy-100">
                      {shown.map((item) => {
                        const style = ACTION_STYLE[item.action];
                        return (
                          <tr key={item.rows[0]} className={item.errors.length ? 'bg-red-50/40' : ''}>
                            <td className="whitespace-nowrap px-3 py-2 align-top font-mono text-xs text-navy-500">
                              {item.rows.length > 1 ? `${item.rows[0]}–${item.rows[item.rows.length - 1]}` : item.rows[0]}
                            </td>
                            <td className="px-3 py-2 align-top">
                              <p className="font-semibold text-navy-900">{item.product.name || <em className="text-navy-400">no name</em>}</p>
                              <p className="font-mono text-[11px] text-navy-400">
                                {item.product.slug} · {item.product.variants.length} model{item.product.variants.length === 1 ? '' : 's'}
                              </p>
                            </td>
                            <td className="px-3 py-2 align-top">
                              {item.errors.length ? (
                                <span className="inline-flex rounded-full bg-red-100 px-2 py-0.5 text-xs font-semibold text-red-700">Skipped</span>
                              ) : (
                                <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${style.cls}`}>{style.label}</span>
                              )}
                            </td>
                            <td className="px-3 py-2 align-top text-xs">
                              {item.errors.map((e) => (
                                <p key={e} className="flex items-start gap-1 text-red-700">
                                  <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0" />
                                  {e}
                                </p>
                              ))}
                              {item.errors.length === 0 && item.changes.length > 0 && (
                                <p className="flex items-start gap-1 text-navy-600">
                                  <ArrowRight className="mt-px h-3.5 w-3.5 shrink-0" />
                                  {item.changes.join(', ')}
                                </p>
                              )}
                              {item.warnings.map((w) => (
                                <p key={w} className="flex items-start gap-1 text-amber-700">
                                  <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                                  {w}
                                </p>
                              ))}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {shown.length === 0 && <p className="px-4 py-8 text-center text-sm text-navy-500">Nothing in this group.</p>}
                </div>

                {/* Apply */}
                <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <button type="button" className={btn.primary} onClick={() => void apply()} disabled={ready.length === 0 || !!progress}>
                    {progress ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    {progress ?? (ready.length ? `Import ${ready.length} product${ready.length === 1 ? '' : 's'}` : 'Nothing to import')}
                  </button>
                  <p className="text-xs text-navy-500">
                    {withErrors.length > 0
                      ? `${withErrors.length} product${withErrors.length === 1 ? '' : 's'} with problems will be skipped — fix the file and import again to include them.`
                      : counts.unchanged > 0
                        ? `${counts.unchanged} unchanged product${counts.unchanged === 1 ? '' : 's'} will be skipped.`
                        : 'All rows look good.'}
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </Section>
    </div>
  );
}
