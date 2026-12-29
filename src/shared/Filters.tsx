import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';

/** Texto da opção na tela: datas como 29/05/2026. O valor do filtro continua o mesmo. */
export function optionText(value: string) {
  if (value === '__blank__') return 'Sem data / sem status';
  return value.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3/$2/$1');
}
export function optionMatches(value: string, query: string) {
  return optionText(value).toLocaleLowerCase('pt-BR').includes(query.trim().toLocaleLowerCase('pt-BR'));
}

export function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = 'Todas as opções',
}: {
  value: string;
  options: string[];
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [open]);
  const shown = options.filter(x => optionMatches(x, query));
  return (
    <div className="searchable-select" ref={ref}>
      <button
        type="button"
        className="searchable-select-trigger"
        onClick={() => {
          setOpen(v => !v);
          setQuery('');
        }}
      >
        {value ? optionText(value) : placeholder}
        <span>▾</span>
      </button>
      {open && (
        <div className="searchable-select-menu">
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Digitar para pesquisar..."
          />
          <div className="searchable-select-options">
            <button
              type="button"
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
            >
              {placeholder}
            </button>
            {shown.map(x => (
              <button
                type="button"
                key={x}
                className={value === x ? 'active' : ''}
                onClick={() => {
                  onChange(x);
                  setOpen(false);
                }}
              >
                {optionText(x)}
              </button>
            ))}
            {!shown.length && <small>Nenhuma opção encontrada.</small>}
          </div>
        </div>
      )}
    </div>
  );
}
export function SearchableMultiFilter({
  label,
  value,
  options,
  onChange,
  compact = false,
}: {
  compact?: boolean;
  label: string;
  value: string[];
  options: string[];
  onChange: (v: string[]) => void;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [open]);
  const shown = options.filter(x => optionMatches(x, query));
  return (
    <div className="searchable-multi" ref={ref}>
      {!compact && <span>{label}</span>}
      <button
        type="button"
        className="searchable-select-trigger"
        aria-expanded={open}
        data-active={value.length > 0 || undefined}
        onClick={() => {
          setOpen(v => !v);
          setQuery('');
        }}
      >
        {compact
          ? label + (value.length ? ` (${value.length})` : '')
          : value.length
            ? `${value.length} selecionado(s)`
            : 'Todas as opções'}
        <span>▾</span>
      </button>
      {open && (
        <div className="searchable-select-menu multi">
          <input
            autoFocus
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Digitar para pesquisar..."
          />
          <div className="searchable-multi-actions">
            <button type="button" onClick={() => onChange(Array.from(new Set([...value, ...shown])))}>
              Selecionar todos
            </button>
            <button type="button" onClick={() => onChange([])}>
              Limpar
            </button>
          </div>
          <div className="searchable-select-options">
            {shown.map(x => (
              <label key={x}>
                <input
                  type="checkbox"
                  checked={value.includes(x)}
                  onChange={e => onChange(e.target.checked ? [...value, x] : value.filter(v => v !== x))}
                />
                {optionText(x)}
              </label>
            ))}
            {!shown.length && <small>Nenhuma opção encontrada.</small>}
          </div>
          <button className="searchable-multi-ok" type="button" onClick={() => setOpen(false)}>
            OK
          </button>
        </div>
      )}
    </div>
  );
}

export function HeaderColumnFilter({
  label,
  values,
  selected,
  onChange,
  onOpen,
  loading = false,
}: {
  label: string;
  values: string[];
  selected: string[];
  onChange: (v: string[]) => void;
  onOpen?: () => void;
  loading?: boolean;
}) {
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState('');
  const [pos, setPos] = useState({ left: 0, top: 0, width: 270, maxHeight: 320 });
  const ref = useRef<HTMLDivElement>(null),
    menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const y = window.scrollY,
      body = document.body,
      html = document.documentElement;
    const old = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      width: body.style.width,
      overflow: body.style.overflow,
      htmlOverflow: html.style.overflow,
    };
    body.style.position = 'fixed';
    body.style.top = `-${y}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';
    body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    const outside = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', esc);
    return () => {
      body.style.position = old.position;
      body.style.top = old.top;
      body.style.left = old.left;
      body.style.right = old.right;
      body.style.width = old.width;
      body.style.overflow = old.overflow;
      html.style.overflow = old.htmlOverflow;
      window.scrollTo(0, y);
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);
  const shown = values.filter(v => optionMatches(v, query));
  const [visibleCount, setVisibleCount] = useState(100);
  const menu = open
    ? createPortal(
        <>
          <div
            className="header-filter-backdrop"
            onClick={() => setOpen(false)}
            onWheel={e => {
              e.preventDefault();
              e.stopPropagation();
            }}
          />
          <div
            ref={menuRef}
            className="header-filter-menu"
            style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}
            onWheel={e => {
              const el = (e.target as HTMLElement).closest('.header-filter-options') as HTMLElement | null;
              if (!el) {
                e.preventDefault();
                return;
              }
              if (
                (el.scrollTop <= 0 && e.deltaY < 0) ||
                (el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && e.deltaY > 0)
              )
                e.preventDefault();
              e.stopPropagation();
            }}
          >
            <input
              autoFocus
              value={query}
              onChange={e => {
                setQuery(e.target.value);
                setVisibleCount(100);
              }}
              placeholder="Pesquisar opções..."
            />
            <div className="header-filter-actions">
              <button
                type="button"
                disabled={loading || !shown.length}
                onClick={() => onChange(Array.from(new Set([...selected, ...shown])))}
              >
                Selecionar todos
              </button>
              <button type="button" onClick={() => onChange([])}>
                Limpar
              </button>
            </div>
            <div className="header-filter-options">
              {shown.slice(0, visibleCount).map(v => (
                <label key={v}>
                  <input
                    type="checkbox"
                    checked={selected.includes(v)}
                    onChange={e =>
                      onChange(e.target.checked ? [...selected, v] : selected.filter(x => x !== v))
                    }
                  />
                  <span>{optionText(v)}</span>
                </label>
              ))}
              {loading && <small role="status">Carregando opções…</small>}
              {!loading && !shown.length && <small>Nenhuma opção encontrada.</small>}
              {shown.length > visibleCount && (
                <button type="button" onClick={() => setVisibleCount(count => count + 100)}>
                  Mostrar mais opções
                </button>
              )}
            </div>
            <button className="header-filter-ok" onClick={() => setOpen(false)}>
              OK
            </button>
          </div>
        </>,
        document.body
      )
    : null;
  return (
    <div className="header-column-filter" ref={ref}>
      <button
        type="button"
        className="header-column-trigger"
        onClick={e => {
          if (open) {
            setOpen(false);
            return;
          }
          const r = e.currentTarget.getBoundingClientRect();
          const width = Math.min(290, window.innerWidth - 24),
            left = Math.max(12, Math.min(r.left, window.innerWidth - width - 12)),
            top = Math.max(12, Math.min(r.bottom + 5, window.innerHeight - 260));
          setPos({ left, top, width, maxHeight: Math.max(180, window.innerHeight - top - 16) });
          setQuery('');
          setVisibleCount(100);
          setOpen(true);
          onOpen?.();
        }}
      >
        {label}
        <span>▾</span>
        {selected.length > 0 && <i>{selected.length}</i>}
      </button>
      {menu}
    </div>
  );
}
