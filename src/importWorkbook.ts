export type ImportedRow = Record<string, unknown>;

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const d = String(value.getUTCDate()).padStart(2,"0");
    const m = String(value.getUTCMonth()+1).padStart(2,"0");
    return `${d}/${m}/${value.getUTCFullYear()}`;
  }
  return value;
}
export function normalizeRows(rows: ImportedRow[]): ImportedRow[] {
  return rows.map(row => Object.fromEntries(Object.entries(row).map(([k,v]) => [k,normalizeValue(v)])));
}
export function dateBRToISO(value: string): string | null {
  const m=value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if(!m) return null;
  const [,dd,mm,yyyy]=m; const d=Number(dd), mo=Number(mm), y=Number(yyyy);
  const check=new Date(Date.UTC(y,mo-1,d));
  if(check.getUTCFullYear()!==y||check.getUTCMonth()!==mo-1||check.getUTCDate()!==d) return null;
  return `${yyyy}-${mm}-${dd}`;
}
export async function readWorkbook(file: File): Promise<{sheetName:string;headers:string[];rows:ImportedRow[];nonEmptyRows:number}> {
  const XLSX=await import("xlsx");
  const wb=XLSX.read(await file.arrayBuffer(),{type:"array",cellDates:true,cellNF:true,dateNF:"dd/mm/yyyy"});
  const sheetName=wb.SheetNames[0]; if(!sheetName) throw new Error("O arquivo não possui planilhas.");
  const raw=XLSX.utils.sheet_to_json<ImportedRow>(wb.Sheets[sheetName],{defval:null,raw:true});
  const rows=normalizeRows(raw).filter(r=>Object.values(r).some(v=>v!==null&&v!==""));
  return {sheetName,headers:rows.length?Object.keys(rows[0]):[],rows,nonEmptyRows:rows.length};
}