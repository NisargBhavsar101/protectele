import { parseCsv, toCsv, type Row } from './csv';
import { buildXlsx, readXlsx, type Sheet } from './xlsx';

export type { Row } from './csv';
export type SpreadsheetFormat = 'csv' | 'xlsx';

const MAX_IMPORT_BYTES = 10 * 1024 * 1024;

export const SPREADSHEET_ACCEPT =
  '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Read a CSV or .xlsx file into rows of trimmed-at-the-edges strings. Empty rows are dropped. */
export async function readSpreadsheet(file: File, preferSheet?: string): Promise<Row[]> {
  if (file.size > MAX_IMPORT_BYTES) throw new Error('The file is larger than 10 MB.');
  const name = file.name.toLowerCase();
  let rows: Row[];
  if (name.endsWith('.xlsx')) {
    rows = await readXlsx(await file.arrayBuffer(), preferSheet);
  } else if (name.endsWith('.csv') || name.endsWith('.txt') || file.type === 'text/csv') {
    rows = parseCsv(await file.text());
  } else if (name.endsWith('.xls')) {
    throw new Error('Old .xls files are not supported. In Excel choose File → Save As → Excel Workbook (.xlsx) or CSV.');
  } else {
    throw new Error('Choose a .csv or .xlsx file.');
  }
  return rows
    .map((r) => r.map((c) => (c ?? '').replace(/\r\n?/g, '\n').trim()))
    .filter((r) => r.some((c) => c !== ''));
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Download rows as CSV (first sheet only) or as an .xlsx workbook.
 * `basename` has no extension.
 */
export function downloadSpreadsheet(format: SpreadsheetFormat, basename: string, sheets: Sheet[]) {
  if (format === 'csv') {
    download(new Blob([toCsv(sheets[0].rows)], { type: 'text/csv;charset=utf-8' }), `${basename}.csv`);
  } else {
    download(buildXlsx(sheets), `${basename}.xlsx`);
  }
}

export function datedName(prefix: string) {
  return `${prefix}-${new Date().toISOString().slice(0, 10)}`;
}

export type { Sheet };
