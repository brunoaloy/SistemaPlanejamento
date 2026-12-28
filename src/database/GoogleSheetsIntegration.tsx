import { useState, useEffect } from 'react';
import { FileSpreadsheet } from 'lucide-react';

export function GoogleSheetsIntegration({
  onNotice,
  onSynced,
}: {
  onNotice: (s: string) => void;
  onSynced: () => Promise<void>;
}) {
  const [status, setStatus] = useState<any>(null),
    [url, setUrl] = useState(''),
    [gid, setGid] = useState('0');
  const [preview, setPreview] = useState<any>(null),
    [approved, setApproved] = useState<string[]>([]),
    [filter, setFilter] = useState('all'),
    [page, setPage] = useState(0),
    [busy, setBusy] = useState(false),
    [expanded, setExpanded] = useState(false);
  const pageSize = 50;
  async function refresh() {
    try {
      const r = await fetch('/api/google-sheets/status');
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao consultar a integração.');
      setStatus(d);
      if (d.spreadsheet_id)
        setUrl(`https://docs.google.com/spreadsheets/d/${d.spreadsheet_id}/edit?gid=${d.gid}#gid=${d.gid}`);
      setGid(String(d.gid ?? '0'));
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao consultar a integração Google Sheets.');
    }
  }
  useEffect(() => {
    refresh();
  }, []);
  async function saveConfig() {
    setBusy(true);
    try {
      const r = await fetch('/api/google-sheets/configure', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ spreadsheet_url: url, gid }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao salvar origem.');
      await refresh();
      setPreview(null);
      onNotice('Origem do Google Sheets salva.');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao salvar origem.');
    } finally {
      setBusy(false);
    }
  }
  async function makePreview() {
    setBusy(true);
    setPreview(null);
    setApproved([]);
    try {
      const r = await fetch('/api/google-sheets/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao ler Google Sheets.');
      setPreview(d);
      setPage(0);
      setFilter('all');
      onNotice(
        `Prévia pronta: ${d.counts.new_count} novas, ${d.counts.changed_count} com diferenças, ${d.counts.same_count} iguais.`
      );
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao preparar prévia.');
    } finally {
      setBusy(false);
    }
  }
  async function commit() {
    if (!preview) return;
    const c = preview.counts;
    if (
      !window.confirm(
        `Confirmar sincronização da aba "${preview.sheet_title}"?\n\nNovas ordens: ${c.new_count}\nAtualizações aprovadas: ${approved.length}\nOrdens iguais (preservadas): ${c.same_count}\nLinhas inválidas: ${c.invalid_count}\nRepetições na planilha: ${c.duplicate_count}\n\nRegistros ausentes na planilha NÃO serão apagados.`
      )
    )
      return;
    setBusy(true);
    try {
      const r = await fetch('/api/google-sheets/commit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preview_id: preview.preview_id, approved_updates: approved }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao confirmar sincronização.');
      setPreview(null);
      setApproved([]);
      await refresh();
      await onSynced();
      onNotice(
        `Google Sheets sincronizado: ${d.inserted} novas, ${d.updated} atualizadas, ${d.same} iguais preservadas, ${d.skipped_updates} alterações não aprovadas ignoradas.`
      );
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao confirmar sincronização.');
    } finally {
      setBusy(false);
    }
  }
  const items = (preview?.items || []).filter(
    (x: any) =>
      filter === 'all' ||
      (filter === 'new' && x.kind === 'new') ||
      (filter === 'update' && x.kind === 'update') ||
      (filter === 'invalid' && ['invalid', 'duplicate-paste'].includes(x.kind))
  );
  const pages = Math.max(1, Math.ceil(items.length / pageSize)),
    shown = items.slice(page * pageSize, (page + 1) * pageSize),
    updateItems = (preview?.items || []).filter((x: any) => x.kind === 'update');
  return (
    <div className="google-sheets-panel">
      <div className="google-sheets-head">
        <div>
          <h3>
            <FileSpreadsheet size={18} /> Integração Google Sheets
          </h3>
          <p>
            {status?.last_sync_at
              ? `Última sincronização: ${new Date(status.last_sync_at).toLocaleString('pt-BR')} · ${status.last_sync_by || '—'}`
              : 'Nenhuma sincronização registrada.'}
          </p>
        </div>
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls="google-sheets-settings"
          onClick={() => setExpanded(v => !v)}
        >
          {expanded ? 'Recolher' : 'Configurar / sincronizar'}
        </button>
      </div>
      {expanded && (
        <div id="google-sheets-settings" className="google-sheets-settings">
          <div className="google-sheets-status">
            <span className={`google-dot ${status?.credential_found ? 'ok' : 'missing'}`} />
            <b>{status?.credential_found ? 'Credencial encontrada' : 'Credencial ainda não instalada'}</b>
            {status?.service_account_email && (
              <small>
                Compartilhe a planilha com: <b>{status.service_account_email}</b>
              </small>
            )}
            {status?.last_sync_counts && (
              <small>
                {status.last_sync_counts.inserted} novas · {status.last_sync_counts.updated} atualizadas ·{' '}
                {status.last_sync_counts.invalid} inválidas · {status.last_sync_counts.duplicates} repetidas ·{' '}
                {status.last_sync_counts.skipped_updates} alterações não aprovadas
              </small>
            )}
          </div>
          {!status?.credential_found && (
            <div className="google-sheets-warning">
              <b>Etapa necessária no computador servidor:</b> crie uma Conta de Serviço do Google, ative a
              Google Sheets API e coloque o arquivo JSON da chave em{' '}
              <code>secrets\google_sheets_service_account.json</code>. Depois, compartilhe a planilha com o
              e-mail da Conta de Serviço como <b>Leitor</b>. Não torne a planilha pública e não envie esse
              JSON pelo chat ou GitHub.
            </div>
          )}
          <div className="google-sheets-config">
            <label>
              Link da planilha
              <input
                value={url}
                onChange={e => setUrl(e.target.value)}
                placeholder="https://docs.google.com/spreadsheets/d/..."
              />
            </label>
            <label>
              GID da aba
              <input value={gid} onChange={e => setGid(e.target.value)} inputMode="numeric" />
            </label>
            <button type="button" onClick={saveConfig} disabled={busy}>
              Salvar origem
            </button>
            <button
              type="button"
              className="primary"
              onClick={makePreview}
              disabled={busy || !status?.credential_found}
            >
              {busy ? 'Consultando...' : 'Buscar e comparar'}
            </button>
          </div>
          {preview && (
            <div className="google-sheets-preview">
              <div className="google-sheets-summary">
                <b>Prévia: {preview.sheet_title}</b>
                <span>{preview.total_rows.toLocaleString('pt-BR')} linha(s) na origem</span>
                <div className="google-sheets-counts">
                  <span>
                    <b>{preview.counts.new_count}</b> novas
                  </span>
                  <span>
                    <b>{preview.counts.changed_count}</b> diferenças
                  </span>
                  <span>
                    <b>{preview.counts.same_count}</b> iguais
                  </span>
                  <span>
                    <b>{preview.counts.invalid_count + preview.counts.duplicate_count}</b> inválidas/repetidas
                  </span>
                </div>
              </div>
              {updateItems.length > 0 && (
                <div className="google-sheets-update-actions">
                  <label>
                    <input
                      type="checkbox"
                      checked={approved.length === updateItems.length && updateItems.length > 0}
                      onChange={e =>
                        setApproved(e.target.checked ? updateItems.map((x: any) => x.execution_order) : [])
                      }
                    />{' '}
                    Aprovar todas as {updateItems.length} atualizações encontradas
                  </label>
                  <span>{approved.length} atualização(ões) aprovada(s)</span>
                </div>
              )}
              <div className="google-sheets-filters">
                <button
                  className={filter === 'all' ? 'active' : ''}
                  onClick={() => {
                    setFilter('all');
                    setPage(0);
                  }}
                >
                  Todas as diferenças
                </button>
                <button
                  className={filter === 'new' ? 'active' : ''}
                  onClick={() => {
                    setFilter('new');
                    setPage(0);
                  }}
                >
                  Novas
                </button>
                <button
                  className={filter === 'update' ? 'active' : ''}
                  onClick={() => {
                    setFilter('update');
                    setPage(0);
                  }}
                >
                  Alterações
                </button>
                <button
                  className={filter === 'invalid' ? 'active' : ''}
                  onClick={() => {
                    setFilter('invalid');
                    setPage(0);
                  }}
                >
                  Inválidas/repetidas
                </button>
              </div>
              <div className="tablewrap google-sheets-review">
                <table>
                  <thead>
                    <tr>
                      <th>Linha</th>
                      <th>Ordem de Execução</th>
                      <th>Tipo</th>
                      <th>Diferenças</th>
                      <th>Aplicar atualização</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((x: any) => (
                      <tr key={`${x.line}-${x.execution_order}`}>
                        <td>{x.line}</td>
                        <td>
                          <b>{x.execution_order || '—'}</b>
                        </td>
                        <td>
                          {x.kind === 'new'
                            ? 'Nova ordem'
                            : x.kind === 'update'
                              ? 'Dados diferentes'
                              : x.kind === 'duplicate-paste'
                                ? 'Repetida'
                                : 'Inválida'}
                        </td>
                        <td>
                          {Object.entries(x.differences || {}).map(([k, v]: any) => (
                            <div key={k}>
                              <b>{k}:</b> {v.old || '∅'} → <b>{v.new || '∅'}</b>
                            </div>
                          ))}
                          {x.kind === 'new'
                            ? 'Será adicionada à Base de Dados.'
                            : x.issue && x.kind !== 'update'
                              ? x.issue
                              : ''}
                        </td>
                        <td>
                          {x.kind === 'update' ? (
                            <label className="google-approve">
                              <input
                                type="checkbox"
                                checked={approved.includes(x.execution_order)}
                                onChange={e =>
                                  setApproved(old =>
                                    e.target.checked
                                      ? [...old, x.execution_order]
                                      : old.filter(v => v !== x.execution_order)
                                  )
                                }
                              />{' '}
                              Aprovar
                            </label>
                          ) : x.kind === 'new' ? (
                            'Automática'
                          ) : (
                            'Ignorar'
                          )}
                        </td>
                      </tr>
                    ))}
                    {!shown.length && (
                      <tr>
                        <td colSpan={5}>Nenhum item nesta categoria.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="google-sheets-pager">
                <span>
                  Exibindo {items.length ? Math.min(items.length, page * pageSize + 1) : 0}–
                  {Math.min(items.length, (page + 1) * pageSize)} de {items.length} item(ns) de revisão
                </span>
                <button disabled={page === 0} onClick={() => setPage(v => v - 1)}>
                  Anterior
                </button>
                <button disabled={page >= pages - 1} onClick={() => setPage(v => v + 1)}>
                  Próxima
                </button>
              </div>
              <div className="google-sheets-commit">
                <small>
                  Novas ordens serão adicionadas. Atualizações existentes só entram com aprovação. Ordens
                  iguais são preservadas; registros que não aparecem na planilha não serão excluídos.
                </small>
                <button
                  type="button"
                  className="primary"
                  onClick={commit}
                  disabled={busy || (!preview.counts.new_count && !approved.length)}
                >
                  {busy ? 'Sincronizando...' : 'Confirmar sincronização'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
