import { useRef } from 'react';
import TablePreferences from '../TablePreferences';

export async function copyTextCompat(text: string): Promise<boolean> {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* tenta o método compatível com HTTP na rede local */
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.setAttribute('aria-hidden', 'true');
  area.style.position = 'fixed';
  area.style.left = '-10000px';
  area.style.top = '0';
  area.style.opacity = '0';
  const focused = document.activeElement;
  const container =
    focused?.closest('dialog[open]') || document.querySelector('dialog:modal') || document.body;
  container.appendChild(area);
  try {
    area.focus({ preventScroll: true });
    area.select();
    area.setSelectionRange(0, area.value.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
    if (focused instanceof HTMLElement && focused.isConnected) focused.focus({ preventScroll: true });
  }
}
export function CopyIcon() {
  return <span aria-hidden="true">▣</span>;
}

export function SpreadsheetCopyArea({
  className,
  children,
  onScroll,
  loading = false,
}: {
  className: string;
  children: any;
  onScroll?: (e: any) => void;
  loading?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null),
    anchor = useRef<{ r: number; c: number } | null>(null),
    dragging = useRef(false),
    suppressClick = useRef(false),
    lastCell = useRef<{ r: number; c: number } | null>(null),
    downPoint = useRef<{ x: number; y: number } | null>(null);
  const paint = (r1: number, c1: number, r2: number, c2: number, additive = false) => {
    const el = root.current;
    if (!el) return;
    const minR = Math.min(r1, r2),
      maxR = Math.max(r1, r2),
      minC = Math.min(c1, c2),
      maxC = Math.max(c1, c2);
    el.querySelectorAll('tbody tr').forEach((tr, ri) =>
      tr.querySelectorAll('td').forEach((td, ci) => {
        const inside = ri >= minR && ri <= maxR && ci >= minC && ci <= maxC;
        if (!additive) (td as HTMLElement).classList.remove('excel-cell-selected');
        if (inside) (td as HTMLElement).classList.add('excel-cell-selected');
      })
    );
  };
  const cellFrom = (target: EventTarget | null) => {
    const td = (target as HTMLElement | null)?.closest?.('td');
    const tr = td?.closest('tbody tr');
    if (!td || !tr || !root.current?.contains(td)) return null;
    return {
      r: Array.from(tr.parentElement?.children || []).indexOf(tr),
      c: Array.from(tr.children).indexOf(td),
    };
  };
  const down = (e: any) => {
    if ((e.target as HTMLElement).closest('button,input,select,textarea,a')) return;
    const p = cellFrom(e.target);
    if (!p) return;
    lastCell.current = p;
    downPoint.current = { x: e.clientX, y: e.clientY };
    suppressClick.current = !!(e.ctrlKey || e.metaKey || e.shiftKey);
    e.preventDefault();
    if (e.shiftKey && anchor.current) {
      paint(anchor.current.r, anchor.current.c, p.r, p.c);
      dragging.current = false;
    } else if (e.ctrlKey || e.metaKey) {
      const td = (e.target as HTMLElement).closest('td') as HTMLElement;
      td.classList.toggle('excel-cell-selected');
      anchor.current = p;
      dragging.current = false;
    } else {
      anchor.current = p;
      dragging.current = true;
      paint(p.r, p.c, p.r, p.c);
    }
    root.current?.focus();
  };
  const over = (e: any) => {
    const p = cellFrom(e.target);
    if (
      p &&
      lastCell.current &&
      (p.r !== lastCell.current.r || p.c !== lastCell.current.c) &&
      dragging.current
    )
      suppressClick.current = true;
    if (!dragging.current || !anchor.current) return;
    if (p) paint(anchor.current.r, anchor.current.c, p.r, p.c);
  };
  const move = (e: any) => {
    if (
      downPoint.current &&
      dragging.current &&
      Math.hypot(e.clientX - downPoint.current.x, e.clientY - downPoint.current.y) > 4
    )
      suppressClick.current = true;
  };
  const clickCapture = (e: any) => {
    if (suppressClick.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick.current = false;
    }
    downPoint.current = null;
  };
  const copy = (e: any) => {
    const el = root.current;
    if (!el) return;
    const cells = Array.from(
      el.querySelectorAll('td.excel-cell-selected:not(.table-pref-hidden)')
    ) as HTMLTableCellElement[];
    if (!cells.length) return;
    const rows = new Map<number, Map<number, string>>();
    cells.forEach(td => {
      const tr = td.closest('tr');
      const r = Array.from(tr?.parentElement?.children || []).indexOf(tr as Element);
      const c = Array.from(tr?.children || []).indexOf(td);
      if (!rows.has(r)) rows.set(r, new Map());
      rows.get(r)!.set(c, (td.innerText || td.textContent || '').trim());
    });
    const rkeys = Array.from(rows.keys()).sort((a, b) => a - b),
      ckeys = Array.from(
        new Set(cells.map(td => Array.from(td.closest('tr')?.children || []).indexOf(td)))
      ).sort((a, b) => a - b);
    const text = rkeys.map(r => ckeys.map(c => rows.get(r)?.get(c) ?? '').join('\t')).join('\n');
    e.preventDefault();
    e.clipboardData.setData('text/plain', text);
  };
  return (
    <>
      <TablePreferences root={root} storageKey={'planejamento.columns.' + className} loading={loading} />
      <div
        ref={root}
        className={className}
        tabIndex={0}
        aria-busy={loading}
        onScroll={onScroll}
        onMouseDown={down}
        onMouseOver={over}
        onMouseMove={move}
        onMouseUp={() => {
          dragging.current = false;
        }}
        onClickCapture={clickCapture}
        onCopy={copy}
      >
        {children}
      </div>
    </>
  );
}
