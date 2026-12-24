export interface CsvRow {
  cells: string[];
  /** the line in the file where the row starts */
  line: number;
}

/**
 * Parse CSV text (RFC 4180): quoted fields may hold commas, quotes ("")
 * and line breaks. A leading byte order mark is dropped, CRLF and LF both
 * end a row, and a trailing empty line adds no row. A quote that is never
 * closed throws, naming the line it opened on.
 */
export function parseCsvRows(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let cells: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  let quoteLine = 1;
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const endRow = () => {
    cells.push(field);
    rows.push({ cells, line: rowLine });
    cells = [];
    field = '';
  };
  for (; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === '\n' || (c === '\r' && text[i + 1] !== '\n')) line++;
        field += c;
      }
    } else if (c === '"' && field === '') {
      quoted = true;
      quoteLine = line;
    } else if (c === ',') {
      cells.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      endRow();
      line++;
      rowLine = line;
    } else field += c;
  }
  if (quoted) throw new Error(`第 ${quoteLine} 行开始的引号没有闭合`);
  if (field !== '' || cells.length) endRow();
  return rows;
}

export const parseCsv = (text: string): string[][] =>
  parseCsvRows(text).map((r) => r.cells);

/** Rows as objects keyed by the header row, each with its line in the file. */
export function readTable(text: string): {
  header: string[];
  records: { line: number; get: (key: string) => string }[];
} {
  const [first, ...rest] = parseCsvRows(text);
  const header = (first?.cells ?? []).map((h) => h.trim());
  const records = rest
    .filter(({ cells }) => cells.some((c) => c.trim() !== ''))
    .map(({ cells, line }) => ({
      line,
      get: (key: string) => (cells[header.indexOf(key)] ?? '').trim(),
    }));
  return { header, records };
}
