export const RETURN_BULK_STATUSES = ['Executado', 'Não executado', 'Reprogramar'] as const;

export function normalizeReturnBulkStatus(value: string) {
 const key = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();
 return RETURN_BULK_STATUSES.find(status => key(status) === key(value));
}

/** Excel copies as tab-separated text, with quoted cells for embedded tabs/newlines. */
export function parseReturnBulkGrid(raw: string): string[][] {
 if (!raw) return [];
 const input = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
 const rows: string[][] = [];
 let row: string[] = [], cell = '', quoted = false, cellStarted = false;
 const endCell = () => { row.push(cell); cell = ''; cellStarted = false };
 for (let i = 0; i < input.length; i++) {
  const char = input[i];
  if (quoted) {
   if (char === '"' && input[i + 1] === '"') { cell += '"'; i++ }
   else if (char === '"' && (input[i + 1] === undefined || input[i + 1] === '\t' || input[i + 1] === '\n')) quoted = false;
   else cell += char;
  } else if (char === '"' && !cellStarted && /"(?:[\t\n]|$)/.test(input.slice(i + 1))) {
   quoted = true; cellStarted = true;
  } else if (char === '\t') endCell();
  else if (char === '\n') { endCell(); rows.push(row); row = [] }
  else { cell += char; cellStarted = true }
 }
 // A terminal newline ends the last Excel row, but blank rows in the range stay aligned.
 if (row.length || cellStarted || !input.endsWith('\n')) { endCell(); rows.push(row) }
 return rows;
}

export function serializeReturnBulkGrid(rows: string[][]): string {
 return rows.map(row => row.map(cell => /["\t\r\n]/.test(cell) ? '"' + cell.replace(/"/g, '""') + '"' : cell).join('\t')).join('\n');
}
