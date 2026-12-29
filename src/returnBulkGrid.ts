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

/** Texto colado sobre uma observação já escrita: soma, sem apagar nem repetir. */
export function joinObservation(old: string, added: string): string {
 const before = old.trim(), next = added.trim();
 if (!before || !next) return next || old;
 if (before.toLowerCase().includes(next.toLowerCase())) return old;
 if (next.toLowerCase().includes(before.toLowerCase())) return next;
 return before + ' - ' + next;
}

/** Cola um bloco do Excel na grade. Status e motivo são trocados; a observação é preservada. */
export function pasteReturnGrid(matrix: string[][], cells: string[][], startRow: number, startCol: number) {
 const next = matrix.map(row => [...row]);
 let kept = 0;
 cells.forEach((row, ri) => row.forEach((value, ci) => {
  const target = next[startRow + ri], col = startCol + ci, old = target[col];
  target[col] = col === 2 ? joinObservation(old, value) : value;
  if (col === 2 && old.trim() && target[col] !== value) kept++;
 }));
 return { matrix: next, kept };
}

/** Colagem de um valor só na observação: entra onde está o cursor. */
export function insertObservation(old: string, added: string, start: number, end: number) {
 const text = added.replace(/[\r\n]+$/, '').replace(/\s*\n\s*/g, ' '), before = old.slice(0, start), after = old.slice(end);
 const lead = before && !/\s$/.test(before) && !after ? ' ' : '';
 return { value: before + lead + text + after, caret: (before + lead + text).length };
}
