import { useState, useEffect, useRef, useMemo, Fragment } from 'react';
import { keptValue, useKeep } from '../shared/keep';
import { type TableDensity } from '../shared/appearance';
import { API } from '../shared/api';
import { baseVisibleHeaders, filterTitle, databaseColumnClass, isServiceDescription } from './columns';
import { RecordsPagination } from '../shared/Pagination';
import {
  Database,
  CheckCircle2,
  Trash2,
  HardDrive,
  Search,
  Plus,
  Download,
  FileSpreadsheet,
  X,
} from 'lucide-react';
import { GoogleSheetsIntegration } from './GoogleSheetsIntegration';
import { SpreadsheetCopyArea } from '../shared/clipboard';
import { HeaderColumnFilter } from '../shared/Filters';
import { ServicePriceCell } from '../shared/ServicePriceCell';
import { br } from '../calendarDates';
import BaseGrid from '../BaseGrid';

function GeoNovoEditor({
  executionOrder,
  value,
  onSaved,
  onNotice,
}: {
  executionOrder: string;
  value: string;
  onSaved: (os: string, value: string) => void;
  onNotice: (message: string) => void;
}) {
  const [draft, setDraft] = useState(value || ''),
    [busy, setBusy] = useState(false);
  useEffect(() => setDraft(value || ''), [executionOrder, value]);
  async function save() {
    if (busy || draft.trim() === (value || '')) return;
    setBusy(true);
    try {
      const r = await fetch('/api/services/geo-novo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ execution_order: executionOrder, geo_novo: draft.trim() }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao salvar GEO NOVO.');
      onSaved(executionOrder, d.geo_novo || '');
      onNotice(`GEO NOVO da ordem ${executionOrder} atualizado.`);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao salvar GEO NOVO.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="geo-novo-editor">
      <input
        aria-label={`GEO NOVO da ordem ${executionOrder}`}
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter') save();
        }}
        placeholder="Informar GEO NOVO"
      />
      <button
        type="button"
        title="Salvar GEO NOVO"
        disabled={busy || draft.trim() === (value || '')}
        onClick={save}
      >
        {busy ? '...' : 'Salvar'}
      </button>
    </div>
  );
}

type BaseSummary = { open: number; executed: number; excluded: number; stored: number };
/** Reparte a base inteira; a aba aberta traz a própria contagem e a outra é o que sobra. */
function baseSummary(
  view: string,
  data?: { database_rows: number; stored_rows: number; excluded_orders: number }
): BaseSummary | null {
  if (!data) return null;
  const other = Math.max(0, data.stored_rows - data.database_rows - data.excluded_orders);
  return {
    open: view === 'executed' ? other : data.database_rows,
    executed: view === 'executed' ? data.database_rows : other,
    excluded: data.excluded_orders,
    stored: data.stored_rows,
  };
}

type BasePoint = {
  viewMode: string;
  filters: Record<string, string[] | string>;
  draft: Record<string, string[]>;
  quickSearch: string;
  page: number;
  pageSize: number;
};
export function DatabaseView({
  operatorName,
  onNotice,
  isAdmin,
  section,
  onNavigate,
  density,
  setDensity,
  allowEdit = true,
  allowExport = true,
}: {
  operatorName: string;
  onNotice: (s: string) => void;
  isAdmin: boolean;
  section: string;
  onNavigate: (section: string) => void;
  density: TableDensity;
  setDensity: (value: TableDensity) => void;
  allowEdit?: boolean;
  allowExport?: boolean;
}) {
  const viewMode =
    section === 'Serviços Executados' ? 'executed' : section === 'Ordens excluídas' ? 'excluded' : 'base';
  const [headers, setHeaders] = useState<string[]>([]),
    [rows, setRows] = useState<any[]>([]),
    [total, setTotal] = useState(0),
    [summary, setSummary] = useState<BaseSummary | null>(null),
    [page, setPage] = useState(0),
    [pageSize, setPageSize] = useState(25),
    [options, setOptions] = useState<Record<string, string[]>>({}),
    [draft, setDraft] = useState<Record<string, string[]>>({}),
    [filters, setFilters] = useState<Record<string, string[] | string>>({}),
    [openFilter, setOpenFilter] = useState(''),
    [filterSearch, setFilterSearch] = useState<Record<string, string>>({}),
    [loading, setLoading] = useState(false),
    [quickSearch, setQuickSearch] = useState(''),
    [exporting, setExporting] = useState(false),
    [baseOpen, setBaseOpen] = useState(false),
    [basePaste, setBasePaste] = useState(''),
    [basePreview, setBasePreview] = useState<any[]>([]),
    [approvedUpdates, setApprovedUpdates] = useState<string[]>([]),
    [baseBusy, setBaseBusy] = useState(false),
    [gridRows, setGridRows] = useState<any[][]>(Array.from({ length: 12 }, () => Array(26).fill('')));
  const [orderDetail, setOrderDetail] = useState(''),
    [orderHistory, setOrderHistory] = useState<any[]>([]),
    [orderHistoryLoading, setOrderHistoryLoading] = useState(false),
    [excludeBusy, setExcludeBusy] = useState(''),
    [restoreBusy, setRestoreBusy] = useState('');
  const listRequest = useRef<AbortController | null>(null);
  const optionsRequests = useRef(new Map<string, AbortController>());
  const [loadingOptions, setLoadingOptions] = useState<Record<string, boolean>>({});
  function abortFilterOptions() {
    optionsRequests.current.forEach(request => request.abort());
    optionsRequests.current.clear();
  }
  function clearFilterOptions() {
    abortFilterOptions();
    setOptions({});
    setLoadingOptions({});
  }
  async function loadFilterOptions(column: string) {
    if (options[column] || optionsRequests.current.has(column)) return;
    const request = new AbortController();
    optionsRequests.current.set(column, request);
    setLoadingOptions(prev => ({ ...prev, [column]: true }));
    try {
      const params = new URLSearchParams({ view: viewMode, column });
      const response = await fetch(`${API}/api/services/filter-options?${params}`, {
        signal: request.signal,
      });
      if (!response.ok) throw Error('Não foi possível carregar as opções do filtro.');
      const data = await response.json();
      if (!request.signal.aborted) setOptions(prev => ({ ...prev, [column]: data.options?.[column] || [] }));
    } catch (error) {
      if (!request.signal.aborted)
        onNotice(error instanceof Error ? error.message : 'Não foi possível carregar as opções do filtro.');
    } finally {
      if (optionsRequests.current.get(column) === request) {
        optionsRequests.current.delete(column);
        setLoadingOptions(prev => ({ ...prev, [column]: false }));
      }
    }
  }
  const [filterMenuPos, setFilterMenuPos] = useState<{
    left: number;
    top: number;
    width: number;
    maxHeight: number;
  }>({ left: 0, top: 0, width: 300, maxHeight: 360 });
  const filterMenuRef = useRef<HTMLDivElement>(null);
  const visibleHeaders = useMemo(() => baseVisibleHeaders(headers), [headers]);
  async function load(nextPage = 0, nextFilters = filters, nextPageSize = pageSize) {
    listRequest.current?.abort();
    const request = new AbortController();
    listRequest.current = request;
    setLoading(true);
    try {
      const endpoint = viewMode === 'excluded' ? '/api/services/excluded' : '/api/services/data';
      const params = new URLSearchParams({
        view: viewMode,
        limit: String(nextPageSize),
        offset: String(nextPage * nextPageSize),
        filters: JSON.stringify(nextFilters),
      });
      const r = await fetch(`${API}${endpoint}?${params}`, { signal: request.signal });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao carregar registros');
      if (request.signal.aborted) return;
      const nextTotal = d.total || 0;
      const lastPage = Math.max(0, Math.ceil(nextTotal / nextPageSize) - 1);
      if (nextPage > lastPage) {
        await load(lastPage, nextFilters, nextPageSize);
        return;
      }
      setHeaders(d.headers || []);
      setRows((d.rows || []).slice(0, nextPageSize));
      setTotal(nextTotal);
      setSummary(baseSummary(viewMode, d.diagnostics));
      setPage(nextPage);
      setPageSize(nextPageSize);
      if (nextTotal === 0 && d.diagnostics?.database_rows > 0 && !Object.keys(nextFilters).length) {
        onNotice(
          `A listagem retornou 0, mas o SQLite encontrou ${d.diagnostics.database_rows.toLocaleString('pt-BR')} registro(s) nesta área. Verifique os diagnósticos.`
        );
      }
    } catch (e) {
      if (!request.signal.aborted) onNotice(e instanceof Error ? e.message : 'Falha ao carregar registros');
    } finally {
      if (listRequest.current === request) setLoading(false);
    }
  }
  const basePoint = useRef(keptValue<BasePoint>('base'));
  useKeep('base', { viewMode, filters, draft, quickSearch, page, pageSize });
  useEffect(() => {
    // Depois de uma atualização, volta com a pesquisa, os filtros e a página de antes.
    const kept = basePoint.current?.viewMode === viewMode ? basePoint.current : null;
    basePoint.current = undefined;
    setRows([]);
    setTotal(0);
    setPage(kept?.page || 0);
    setFilters(kept?.filters || {});
    setDraft(kept?.draft || {});
    setQuickSearch(kept?.quickSearch || '');
    void load(kept?.page || 0, kept?.filters || {}, kept?.pageSize || pageSize);
    clearFilterOptions();
    return () => {
      listRequest.current?.abort();
      abortFilterOptions();
    };
  }, [viewMode]);
  useEffect(() => {
    if (!openFilter) return;
    const fn = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('.multi-filter-menu') && !t.closest('.multi-filter-trigger')) setOpenFilter('');
    };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [openFilter]);
  // Mantém a página de fundo imóvel enquanto um filtro da Base de Dados estiver aberto.
  useEffect(() => {
    if (!openFilter) return;
    const body = document.body,
      html = document.documentElement;
    const oldBodyOverflow = body.style.overflow,
      oldHtmlOverflow = html.style.overflow,
      oldOverscroll = body.style.overscrollBehavior;
    body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    const wheel = (e: WheelEvent) => {
      const menu = e.target instanceof Element ? e.target.closest('.multi-filter-options') : null;
      if (!menu) {
        e.preventDefault();
        return;
      }
      const el = menu as HTMLElement;
      const canScroll = el.scrollHeight > el.clientHeight;
      const atTop = el.scrollTop <= 0 && e.deltaY < 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1 && e.deltaY > 0;
      if (!canScroll || atTop || atBottom) e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('wheel', wheel, { capture: true, passive: false });
    return () => {
      document.removeEventListener('wheel', wheel, true);
      body.style.overflow = oldBodyOverflow;
      html.style.overflow = oldHtmlOverflow;
      body.style.overscrollBehavior = oldOverscroll;
    };
  }, [openFilter]);
  function apply() {
    const clean: Record<string, string[] | string> = {};
    for (const [key, values] of Object.entries(draft)) {
      if (values.length) clean[key === '_status' ? '_status' : key] = values;
    }
    if (quickSearch.trim()) clean._search = quickSearch.trim();
    setFilters(clean);
    setOpenFilter('');
    load(0, clean);
  }
  function clearFilters() {
    setDraft({});
    setQuickSearch('');
    setFilters({});
    setFilterSearch({});
    setOpenFilter('');
    load(0, {});
  }
  async function exportExcel(filtered: boolean) {
    if (!allowExport) {
      onNotice('Seu perfil não permite exportar.');
      return;
    }
    setExporting(true);
    try {
      const f = filtered ? filters : {};
      const r = await fetch(
        `${API}/api/services/export?view=${viewMode}&filters=${encodeURIComponent(JSON.stringify(f))}`
      );
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao preparar Excel');
      if (!d.rows?.length) throw Error('Não há registros para exportar.');
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.json_to_sheet(d.rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, viewMode === 'executed' ? 'Serviços executados' : 'Base de dados');
      const stamp = new Date().toISOString().slice(0, 10);
      XLSX.writeFile(
        wb,
        `${viewMode === 'executed' ? 'Servicos_Executados' : 'Base_de_dados'}_${filtered ? 'filtrada' : 'completa'}_${stamp}.xlsx`
      );
      onNotice(`${d.rows.length.toLocaleString('pt-BR')} registros exportados para Excel.`);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao exportar Excel');
    } finally {
      setExporting(false);
    }
  }
  async function downloadBaseTemplate() {
    try {
      const XLSX = await import('xlsx');
      const ws = XLSX.utils.aoa_to_sheet([headers]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Cadastro em massa');
      XLSX.writeFile(wb, 'Modelo_Cadastro_Base_de_Dados.xlsx');
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Falha ao baixar modelo.');
    }
  }
  function gridData() {
    const data = gridRows
      .filter(r => r.some(v => String(v ?? '').trim()))
      .map(cells => {
        const row: any = {};
        headers.forEach((h, i) => {
          const value = String(cells[i] ?? '').trim();
          if (value !== '') row[h] = value;
        });
        return row;
      });
    if (!data.length) throw Error('Preencha ou cole pelo menos uma ordem na grade.');
    return data;
  }
  async function previewBasePaste() {
    try {
      const data = gridData();
      setBaseBusy(true);
      const r = await fetch(`${API}/api/base/bulk-preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ headers, rows: data }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setBasePreview(d.items || []);
      setApprovedUpdates([]);
      onNotice(
        `${d.new_count} nova(s), ${d.changed_count} com diferenças, ${d.same_count} já existente(s) sem alterações.`
      );
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao comparar os dados');
    } finally {
      setBaseBusy(false);
    }
  }
  async function saveBasePaste() {
    const selected = basePreview.filter(
      x => x.kind === 'new' || (x.kind === 'update' && approvedUpdates.includes(x.execution_order))
    );
    if (!selected.length) {
      onNotice('Não há novas ordens ou alterações confirmadas para gravar.');
      return;
    }
    if (
      !window.confirm(
        `Gravar ${selected.length} ordem(ns)? Novas serão adicionadas; alterações existentes só serão aplicadas às ordens que você confirmou.`
      )
    )
      return;
    setBaseBusy(true);
    try {
      const r = await fetch(`${API}/api/base/bulk-save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: selected.map(x => x.data), approved_updates: approvedUpdates }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      onNotice(
        `Concluído: ${d.inserted} nova(s), ${d.updated} atualizada(s), ${d.skipped_existing} já existente(s) preservada(s).`
      );
      setBaseOpen(false);
      setBasePaste('');
      setGridRows(Array.from({ length: 12 }, () => Array(headers.length || 26).fill('')));
      setBasePreview([]);
      setApprovedUpdates([]);
      await load(0, filters);
      clearFilterOptions();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao gravar cadastro em massa');
    } finally {
      setBaseBusy(false);
    }
  }
  async function openOrderDetail(os: string) {
    setOrderDetail(os);
    setOrderHistory([]);
    setOrderHistoryLoading(true);
    try {
      const r = await fetch(`${API}/api/services/return-history?os=${encodeURIComponent(os)}`);
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao consultar histórico');
      setOrderHistory(d.history || []);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao consultar histórico');
    } finally {
      setOrderHistoryLoading(false);
    }
  }
  async function excludeFromBase(os: string) {
    if (!isAdmin) {
      onNotice('Somente administradores podem excluir ordens da Base de Dados.');
      return;
    }
    if (
      !window.confirm(
        `Excluir a Ordem ${os} somente da Base de Dados?\n\nEla continuará no Cadastro de Serviços e no Calendário, e o evento ficará registrado no histórico da ordem.`
      )
    )
      return;
    setExcludeBusy(os);
    try {
      const r = await fetch(`${API}/api/services/exclude`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ execution_order: os }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao excluir ordem da Base de Dados.');
      onNotice(
        `Ordem ${os} excluída somente da Base de Dados. Cadastro de Serviços e Calendário preservados.`
      );
      await load(0, filters);
      clearFilterOptions();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao excluir ordem.');
    } finally {
      setExcludeBusy('');
    }
  }
  async function restoreExcludedOrder(os: string) {
    if (!isAdmin) {
      onNotice('Somente administradores podem restaurar ordens excluídas.');
      return;
    }
    if (
      !window.confirm(
        `Restaurar a Ordem ${os} à Base de Dados? O Cadastro de Serviços e o Calendário não serão alterados.`
      )
    )
      return;
    setRestoreBusy(os);
    try {
      const r = await fetch(`${API}/api/services/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ execution_order: os }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao restaurar a ordem.');
      onNotice(`Ordem ${os} restaurada à Base de Dados.`);
      await load(0, filters);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao restaurar ordem.');
    } finally {
      setRestoreBusy('');
    }
  }
  async function saveGeoNovoInBase(os: string, value: string) {
    setRows(old =>
      old.map(row => (String(row._ordem_execucao || '') === os ? { ...row, 'GEO NOVO': value } : row))
    );
    clearFilterOptions();
  }

  async function reloadAfterGoogleSync() {
    await load(0, filters);
    clearFilterOptions();
  }
  const activeFilters = Object.entries(filters);
  const filterSummary = activeFilters.length > 0 && (
    <ul className="db-active-filters" aria-label="Filtros ativos">
      {activeFilters.map(([key, value]) => {
        const label = key === '_search' ? 'Busca' : key === '_status' ? 'Status' : filterTitle(key);
        const text = Array.isArray(value) ? value.join(', ') : value;
        return (
          <li key={key} title={text}>
            <strong>{label}</strong> <span>{text}</span>
          </li>
        );
      })}
    </ul>
  );
  const densityControl = (
    <label className="appearance-control">
      Densidade
      <select value={density} onChange={e => setDensity(e.target.value as TableDensity)}>
        <option value="comfortable">Confortável</option>
        <option value="compact">Compacta</option>
      </select>
    </label>
  );
  const pagination = (
    <RecordsPagination
      label="Paginação da Base de Dados"
      page={page}
      pageSize={pageSize}
      total={total}
      visibleCount={rows.length}
      loading={loading}
      onPage={next => load(next)}
      onPageSize={size => load(0, filters, size)}
    />
  );
  const stateLabel = (r: any) => r._situacao_sistema || 'Não programado';
  const stateClass = (v: string) =>
    v === 'Executado'
      ? 'state-done'
      : v === 'Reprogramar'
        ? 'state-blue'
        : v === 'Não executado'
          ? 'state-notdone'
          : v === 'Programado'
            ? 'state-planned'
            : 'state-never';
  return (
    <section className="panel db-panel" data-density={density}>
      <div className="db-view-tabs">
        <button className={viewMode === 'base' ? 'active' : ''} onClick={() => onNavigate('Base de dados')}>
          <Database size={15} /> Base de Dados
        </button>
        <button
          className={viewMode === 'executed' ? 'active' : ''}
          onClick={() => onNavigate('Serviços Executados')}
        >
          <CheckCircle2 size={15} /> Serviços Executados
        </button>
        {isAdmin && (
          <button
            className={viewMode === 'excluded' ? 'active' : ''}
            onClick={() => onNavigate('Ordens excluídas')}
          >
            <Trash2 size={15} /> Ordens excluídas
          </button>
        )}
      </div>
      {viewMode === 'base' && isAdmin && (
        <GoogleSheetsIntegration onNotice={onNotice} onSynced={reloadAfterGoogleSync} />
      )}
      <div className="db-listing">
        {viewMode === 'excluded' ? (
          <div className="excluded-orders-view">
            <div className="dbstatus dbstatus-main">
              <HardDrive />
              <div className="dbstatus-copy">
                <b>Ordens excluídas da Base de Dados</b>
                <small>
                  {total.toLocaleString('pt-BR')} ordem(ns) · somente administradores podem restaurar
                </small>
              </div>
              <span className="ok">SQLite local</span>
            </div>
            <div className="db-search-row">
              <label className="search">
                <Search size={17} />
                <input
                  aria-label="Pesquisar registros"
                  value={quickSearch}
                  onChange={e => setQuickSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') apply();
                  }}
                  placeholder="Pesquisar ordem, responsável ou motivo"
                />
              </label>
              <button onClick={clearFilters}>Limpar pesquisa</button>
              <button className="primary" onClick={apply}>
                Pesquisar
              </button>
              {densityControl}
            </div>
            {filterSummary}
            <SpreadsheetCopyArea className="tablewrap db-table">
              <table>
                <thead>
                  <tr>
                    <th className="db-order-column">Ordem de Execução</th>
                    <th className="db-description-column">Descrição</th>
                    <th>GEO Antigo</th>
                    <th>GEO Novo</th>
                    <th>Motivo da exclusão</th>
                    <th>Excluída por</th>
                    <th>Data da exclusão</th>
                    <th>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r._ordem_execucao}-${i}`}>
                      <td className="db-order-column">
                        <button
                          className="order-detail-link"
                          onClick={() => openOrderDetail(String(r._ordem_execucao))}
                        >
                          <b>{r._ordem_execucao}</b>
                        </button>
                      </td>
                      <td className="db-description-column">{r['DESCRIÇÃO DA AÇÃO P/ DEF'] || '—'}</td>
                      <td>{r['GEO ANTIGO'] || '—'}</td>
                      <td>{r['GEO NOVO'] || '—'}</td>
                      <td>{r._exclusion?.reason || '—'}</td>
                      <td>{r._exclusion?.excluded_by || '—'}</td>
                      <td>
                        {r._exclusion?.excluded_at
                          ? new Date(r._exclusion.excluded_at).toLocaleString('pt-BR')
                          : '—'}
                      </td>
                      <td>
                        <button
                          className="return-btn"
                          disabled={!!restoreBusy}
                          onClick={() => restoreExcludedOrder(String(r._ordem_execucao))}
                        >
                          {restoreBusy === String(r._ordem_execucao) ? 'Restaurando...' : 'Restaurar à Base'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <div className="empty">
                  {loading ? 'Carregando...' : 'Nenhuma ordem excluída da Base de Dados.'}
                </div>
              )}
            </SpreadsheetCopyArea>
            {pagination}
          </div>
        ) : (
          <>
            <div className="dbstatus dbstatus-main">
              <HardDrive />
              <div className="dbstatus-copy">
                <b>
                  {viewMode === 'executed' ? 'Executadas' : 'A executar'}
                  {summary && ': ' + (viewMode === 'executed' ? summary.executed : summary.open).toLocaleString('pt-BR')}
                </b>
                {summary && (
                  <small>
                    {viewMode === 'executed'
                      ? `A executar: ${summary.open.toLocaleString('pt-BR')}`
                      : `Executadas: ${summary.executed.toLocaleString('pt-BR')}`}
                    {summary.excluded > 0 && ` · Excluídas: ${summary.excluded.toLocaleString('pt-BR')}`}
                    {` · Total na base: ${summary.stored.toLocaleString('pt-BR')}`}
                  </small>
                )}
                {summary && total !== (viewMode === 'executed' ? summary.executed : summary.open) && (
                  <small className="dbstatus-filtered">{total.toLocaleString('pt-BR')} com os filtros aplicados</small>
                )}
              </div>
              <div className="dbstatus-actions">
                {allowEdit && viewMode === 'base' && (
                  <button
                    onClick={() => {
                      setBaseOpen(true);
                      setBasePreview([]);
                      setApprovedUpdates([]);
                      fetch(`${API}/api/services/schema`)
                        .then(r => r.json())
                        .then(d => {
                          const hs = d.headers || headers;
                          setHeaders(hs);
                          setGridRows(Array.from({ length: 12 }, () => Array(hs.length || 26).fill('')));
                        })
                        .catch(() => {});
                    }}
                  >
                    <Plus size={15} /> Adicionar / editar em massa
                  </button>
                )}
                <button onClick={() => exportExcel(false)} disabled={!allowExport || exporting || loading}>
                  <Download size={15} />{' '}
                  {exporting
                    ? 'Preparando...'
                    : viewMode === 'executed'
                      ? 'Excel dos executados'
                      : 'Excel completo'}
                </button>
                <button
                  className="primary"
                  onClick={() => exportExcel(true)}
                  disabled={!allowExport || exporting || loading}
                >
                  <FileSpreadsheet size={15} /> Excel filtrado
                </button>
              </div>
              <span className="ok">SQLite local</span>
            </div>
            <div className="db-search-row">
              <label className="search">
                <Search size={17} />
                <input
                  aria-label="Pesquisar registros"
                  value={quickSearch}
                  onChange={e => setQuickSearch(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === 'Enter') apply();
                  }}
                  placeholder="Pesquisar em toda a base de dados"
                />
              </label>
              <button onClick={clearFilters}>Limpar filtros</button>
              <button className="primary" onClick={apply}>
                Pesquisar
              </button>
              {densityControl}
            </div>
            {filterSummary}
            {viewMode === 'base' ? (
              <div className="db-legend">
                <b>Legenda:</b>
                <span className="state-pill state-never">Não programado</span>
                <span className="state-pill state-planned">Programado</span>
                <span className="state-pill state-notdone">Não executado</span>
                <span className="state-pill state-blue">Reprogramar</span>
              </div>
            ) : (
              <div className="db-legend">
                <b>Situação:</b>
                <span className="state-pill state-done">Executado</span>
                <span>Exibindo ordens com retorno de campo Executado.</span>
              </div>
            )}
            <SpreadsheetCopyArea className="tablewrap db-table excel-copy-area" loading={loading}>
              <table>
                <thead>
                  <tr>
                    {visibleHeaders.map(h => (
                      <Fragment key={h}>
                        <th className={databaseColumnClass(h)}>
                          <HeaderColumnFilter
                            label={filterTitle(h)}
                            values={options[h] || []}
                            onOpen={() => loadFilterOptions(h)}
                            loading={loadingOptions[h]}
                            selected={draft[h] || []}
                            onChange={v => {
                              const next = { ...draft, [h]: v };
                              setDraft(next);
                              const clean: Record<string, string[] | string> = {};
                              for (const [key, vals] of Object.entries(next)) {
                                if (vals.length) clean[key] = vals;
                              }
                              if (quickSearch.trim()) clean._search = quickSearch.trim();
                              setFilters(clean);
                              load(0, clean);
                            }}
                          />
                        </th>
                        {isServiceDescription(h) && <th>Valor de referência</th>}
                      </Fragment>
                    ))}
                    {viewMode === 'executed' && (
                      <>
                        <th>Equipe responsável</th>
                        <th>Data da execução</th>
                        <th>Registrado por</th>
                        <th>Data/hora do retorno</th>
                      </>
                    )}
                    <th>
                      <HeaderColumnFilter
                        label="Status"
                        values={options.Status || []}
                        onOpen={() => loadFilterOptions('Status')}
                        loading={loadingOptions.Status}
                        selected={draft._status || []}
                        onChange={v => {
                          const next = { ...draft, _status: v };
                          setDraft(next);
                          const clean: Record<string, string[] | string> = {};
                          for (const [key, vals] of Object.entries(next)) {
                            if (vals.length) clean[key] = vals;
                          }
                          if (quickSearch.trim()) clean._search = quickSearch.trim();
                          setFilters(clean);
                          load(0, clean);
                        }}
                      />
                    </th>
                    {isAdmin && viewMode === 'base' && <th>Ação</th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r._ordem_execucao}-${r._linha_fonte}-${i}`}>
                      <>
                        {visibleHeaders.map(h => (
                          <Fragment key={h}>
                            <td className={databaseColumnClass(h)} title={String(r[h] ?? '')}>
                              {h.toUpperCase() === 'GEO NOVO' ? (
                                <GeoNovoEditor
                                  executionOrder={String(r['ORDEM DE EXECUÇÃO'] || '')}
                                  value={String(r[h] ?? '')}
                                  onSaved={saveGeoNovoInBase}
                                  onNotice={onNotice}
                                />
                              ) : h.toUpperCase() === 'ORDEM DE EXECUÇÃO' && r[h] ? (
                                <button
                                  className={`order-detail-link order-state state-pill ${stateClass(stateLabel(r))}`}
                                  onClick={() => openOrderDetail(String(r[h]))}
                                  title={`Situação: ${stateLabel(r)} · Consultar histórico da ordem`}
                                >
                                  <b>{String(r[h])}</b>
                                </button>
                              ) : (
                                String(r[h] ?? '') || '—'
                              )}
                            </td>
                            {isServiceDescription(h) && (
                              <td>
                                <ServicePriceCell price={r._valor_servico} />
                              </td>
                            )}
                          </Fragment>
                        ))}
                      </>
                      {viewMode === 'executed' && (
                        <>
                          <td>{r._retorno?.team_code || '—'}</td>
                          <td>{r._retorno?.scheduled_date ? br(r._retorno.scheduled_date) : '—'}</td>
                          <td>{r._retorno?.changed_by || '—'}</td>
                          <td>
                            {r._retorno?.changed_at
                              ? new Date(r._retorno.changed_at).toLocaleString('pt-BR')
                              : '—'}
                          </td>
                        </>
                      )}
                      <td>
                        <span className={`state-pill ${stateClass(stateLabel(r))}`}>{stateLabel(r)}</span>
                      </td>
                      {isAdmin && viewMode === 'base' && (
                        <td>
                          <button
                            className="return-btn danger"
                            disabled={!!excludeBusy || !r._ordem_execucao}
                            title="Excluir somente da Base de Dados; preservar Cadastro de Serviços e Calendário"
                            onClick={() => excludeFromBase(String(r._ordem_execucao))}
                          >
                            <Trash2 size={13} />{' '}
                            {excludeBusy === String(r._ordem_execucao) ? 'Excluindo...' : 'Excluir da Base'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              {!rows.length && (
                <div className="empty">
                  {loading ? 'Carregando...' : 'Nenhum registro encontrado com esses filtros.'}
                </div>
              )}
            </SpreadsheetCopyArea>
            {pagination}
          </>
        )}
      </div>
      {baseOpen && (
        <div
          className="overlay"
          onMouseDown={e => {
            if (e.target === e.currentTarget) setBaseOpen(false);
          }}
        >
          <div className="modal base-grid-modal">
            <div className="modalhead">
              <div>
                <h2>Adicionar / editar ordens na Base</h2>
                <small>
                  Planilha integrada · 26 colunas oficiais · cole diretamente do Excel, sem baixar modelo.
                </small>
              </div>
              <button onClick={() => setBaseOpen(false)}>
                <X />
              </button>
            </div>
            <div className="warning">
              Clique na primeira célula de destino e use Ctrl+V. Para repetir um valor, selecione várias
              células (arraste, use Shift + clique ou clique no título da coluna) e cole: o valor entra em
              todas. A Ordem de Execução identifica cada registro. Se o número mudou, cole também a Indexação:
              a linha “SEM ORDEM” recebe o número novo em vez de virar outra ordem.
            </div>
            <div className="base-grid-toolbar">
              <span>
                <b>{headers.length || 26} colunas</b> ·{' '}
                {gridRows.filter(r => r.some(v => String(v ?? '').trim())).length} linha(s) preenchida(s)
              </span>
              <button
                type="button"
                onClick={() =>
                  setGridRows(old => [
                    ...old,
                    ...Array.from({ length: 10 }, () => Array(headers.length || 26).fill('')),
                  ])
                }
              >
                + Adicionar 10 linhas
              </button>
              <button
                type="button"
                onClick={() => {
                  setGridRows(Array.from({ length: 12 }, () => Array(headers.length || 26).fill('')));
                  setBasePreview([]);
                }}
              >
                Limpar grade
              </button>
            </div>
            <BaseGrid
              headers={headers}
              rows={gridRows}
              onNotice={onNotice}
              onRows={change => {
                setGridRows(change);
                setBasePreview([]);
              }}
            />
            <div className="base-grid-help">
              Dica: copie no Excel somente as linhas de dados (sem o cabeçalho) e cole na primeira célula
              correspondente. Você também pode digitar diretamente nas células.
            </div>
            <div className="confirmrow">
              <span>Novas ordens serão adicionadas; diferenças exigem sua aprovação.</span>
              <button
                className="primary"
                disabled={baseBusy || !gridRows.some(r => r.some(v => String(v ?? '').trim()))}
                onClick={previewBasePaste}
              >
                {baseBusy ? 'Comparando...' : 'Comparar com a Base'}
              </button>
            </div>
            {basePreview.length > 0 && (
              <>
                <div className="db-legend">
                  <span className="state-pill state-planned">Nova ordem</span>
                  <span className="state-pill state-blue">Dados diferentes</span>
                  <span className="state-pill state-never">Já existe igual</span>
                  <span className="state-pill state-notdone">Linha inválida / repetida</span>
                </div>
                <div className="tablewrap base-review-table">
                  <table>
                    <thead>
                      <tr>
                        <th>Linha</th>
                        <th>Ordem de Execução</th>
                        <th>Resultado</th>
                        <th>Diferenças encontradas</th>
                        <th>Confirmar atualização</th>
                      </tr>
                    </thead>
                    <tbody>
                      {basePreview.map((it: any) => (
                        <tr key={`${it.line}-${it.execution_order}`}>
                          <td>{it.line}</td>
                          <td>
                            <b>{it.execution_order || '—'}</b>
                          </td>
                          <td>{it.issue}</td>
                          <td>
                            {Object.entries(it.differences || {}).map(([k, v]: any) => (
                              <div key={k}>
                                <b>{k}:</b> {v.old || '∅'} → <b>{v.new || '∅'}</b>
                              </div>
                            ))}
                          </td>
                          <td>
                            {it.kind === 'update' ? (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <input
                                  type="checkbox"
                                  checked={approvedUpdates.includes(it.execution_order)}
                                  onChange={e =>
                                    setApprovedUpdates(old =>
                                      e.target.checked
                                        ? [...old, it.execution_order]
                                        : old.filter(x => x !== it.execution_order)
                                    )
                                  }
                                />{' '}
                                Aplicar
                              </label>
                            ) : it.kind === 'new' ? (
                              'Nova'
                            ) : it.kind === 'same' ? (
                              'Preservar'
                            ) : (
                              '—'
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <small>
                  Ordens iguais não serão duplicadas. Campos em branco na edição preservam os dados atuais.
                  Alterações só entram após marcar “Aplicar”.
                </small>
                <div className="confirmrow">
                  <span>
                    {basePreview.filter(x => x.kind === 'new').length} novas · {approvedUpdates.length}{' '}
                    atualizações aprovadas · {basePreview.filter(x => x.kind === 'same').length} iguais
                  </span>
                  <button
                    className="primary"
                    disabled={
                      baseBusy || (!basePreview.some(x => x.kind === 'new') && !approvedUpdates.length)
                    }
                    onClick={saveBasePaste}
                  >
                    {baseBusy ? 'Gravando...' : 'Gravar alterações confirmadas'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {orderDetail && (
        <div className="overlay" onClick={() => setOrderDetail('')}>
          <div
            className="modal"
            style={{ width: 'min(760px,100%)', maxHeight: '88vh', overflow: 'auto' }}
            onClick={e => e.stopPropagation()}
          >
            <div className="modalhead">
              <div>
                <h2>Histórico da Ordem {orderDetail}</h2>
                <small>Retornos e eventos administrativos desta Ordem de Execução</small>
              </div>
              <button onClick={() => setOrderDetail('')}>
                <X />
              </button>
            </div>
            {orderHistoryLoading ? (
              <p>Carregando histórico...</p>
            ) : orderHistory.length ? (
              <div className="history-panel">
                {orderHistory.map((h, i) => (
                  <div
                    className={`history-entry ${h.event_type === 'base_exclusion' ? 'history-entry-admin-event' : ''}`}
                    key={h.id || i}
                  >
                    <b>
                      {h.event_type === 'base_exclusion'
                        ? 'Exclusão da Base de Dados'
                        : h.event_type === 'base_restore'
                          ? 'Ordem restaurada à Base de Dados'
                          : h.event_type === 'geo_update'
                            ? 'GEO NOVO atualizado'
                            : `Retorno: ${h.status}`}
                    </b>
                    {h.team_code && h.scheduled_date && (
                      <small>
                        Agendamento: {h.team_code} · {br(h.scheduled_date)}
                      </small>
                    )}
                    <small>
                      Registrado por: {h.changed_by || 'Responsável não informado'} ·{' '}
                      {h.changed_at ? new Date(h.changed_at).toLocaleString('pt-BR') : '—'}
                    </small>
                    {h.reason && <small>Motivo: {h.reason}</small>}
                    {h.observation && <small>Observação: {h.observation}</small>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty">Esta ordem ainda não possui retornos registrados.</div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
