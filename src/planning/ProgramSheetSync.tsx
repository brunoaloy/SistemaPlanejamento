import { useState } from 'react';
import { useTableWindow } from '../shared/useTableWindow';
import { X, RefreshCw, Save } from 'lucide-react';
import { br } from '../calendarDates';
import { RecordsPagination } from '../shared/Pagination';

type ProgramSyncRow = {
  line: number;
  order: string;
  date: string;
  team: string;
  message: string;
  kind?: 'insert' | 'update';
  before?: Record<string, string>;
  after?: Record<string, string>;
  conflict?: Record<string, { previous?: string; system: string; sheet: string }>;
};
type ProgramSyncPreview = {
  token: string;
  items: ProgramSyncRow[];
  review: ProgramSyncRow[];
  identical: number;
  duplicates: number;
  baseline: number;
};
const programSyncFields: Record<string, string> = {
  origin: 'Origem',
  authorization: 'SI',
  status: 'Status',
  reason: 'Motivo',
  observation: 'Observação',
};

export function ProgramSheetSync({
  onClose,
  onSynced,
}: {
  onClose: () => void;
  onSynced: (message: string) => Promise<void>;
}) {
  const [preview, setPreview] = useState<ProgramSyncPreview | null>(null);
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null);
  const [show, setShow] = useState<'changes' | 'conflicts' | 'review'>('changes');
  const [error, setError] = useState('');
  const conflicts = preview?.review.filter(row => row.conflict) ?? [];
  const rows = preview
    ? show === 'changes'
      ? preview.items
      : show === 'conflicts'
        ? conflicts
        : preview.review
    : [];
  const window = useTableWindow(rows, show + String(preview?.token || ''));

  async function request(action: 'preview' | 'commit') {
    if (busy) return;
    setError('');
    setBusy(action);
    if (action === 'preview') setPreview(null);
    try {
      const response = await fetch(`/api/google-sheets/program-sync/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'commit' ? { token: preview?.token } : {}),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'Falha ao sincronizar o Cadastro de Serviços.');
      if (action === 'preview') {
        setPreview(data);
        setShow(
          data.items.length
            ? 'changes'
            : data.review.some((row: ProgramSyncRow) => row.conflict)
              ? 'conflicts'
              : 'review'
        );
      } else {
        await onSynced(
          `Planilha sincronizada. ${data.inserted} cadastro(s) incluído(s), ${data.updated} atualizado(s) e ${data.review} pendência(s) para revisão.`
        );
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Falha na sincronização.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div
      className="overlay"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <section
        className="modal program-sync-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="program-sync-title"
        onClick={event => event.stopPropagation()}
        onKeyDown={event => {
          if (event.key === 'Escape' && !busy) onClose();
        }}
      >
        <div className="modalhead">
          <div>
            <h2 id="program-sync-title">Sincronizar Cadastro de Serviços</h2>
            <small>
              Origem: aba Cadastro de serviço da planilha oficial. Disponível até 03/01/2027; depois, a
              programação é feita só no sistema.
            </small>
          </div>
          <button type="button" disabled={Boolean(busy)} aria-label="Fechar sincronização" onClick={onClose}>
            <X />
          </button>
        </div>
        <div>
          <button
            className="primary"
            type="button"
            disabled={Boolean(busy)}
            onClick={() => request('preview')}
          >
            <RefreshCw size={15} /> {busy === 'preview' ? 'Consultando planilha…' : 'Buscar e comparar'}
          </button>
        </div>
        {error && (
          <div className="warning" role="alert">
            {error}
          </div>
        )}
        {preview && (
          <>
            <p>
              {preview.items.filter(item => item.kind === 'insert').length} novos ·{' '}
              {preview.items.filter(item => item.kind === 'update').length} atualizações · {preview.identical}{' '}
              já conferidos · {preview.review.length} pendências · {preview.duplicates} repetições idênticas
            </p>
            <div className="cadastro-views" aria-label="Resultados da comparação">
              <button
                type="button"
                aria-pressed={show === 'changes'}
                disabled={Boolean(busy)}
                onClick={() => setShow('changes')}
              >
                Alterações a aplicar
              </button>
              <button
                type="button"
                aria-pressed={show === 'conflicts'}
                disabled={Boolean(busy)}
                onClick={() => setShow('conflicts')}
              >
                Conflitos ({conflicts.length})
              </button>
              <button
                type="button"
                aria-pressed={show === 'review'}
                disabled={Boolean(busy)}
                onClick={() => setShow('review')}
              >
                Pendências para revisão
              </button>
            </div>
            <div className="program-sync-results">
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Linha</th>
                      <th scope="col">Ordem</th>
                      <th scope="col">Data</th>
                      <th scope="col">Equipe</th>
                      <th scope="col">Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {window.visible.map(row => (
                      <tr key={row.line}>
                        <td>{row.line}</td>
                        <td>{row.order}</td>
                        <td>{row.date ? br(row.date) : 'Sem data'}</td>
                        <td>{row.team || 'Sem equipe'}</td>
                        <td>
                          <b>{row.message}</b>
                          {row.after && (
                            <ul>
                              {Object.entries(row.after)
                                .filter(([field, value]) => row.before?.[field] !== undefined || value)
                                .map(([field, value]) => (
                                  <li key={field}>
                                    {programSyncFields[field] || field}{' '}
                                    {row.before?.[field] !== undefined && (
                                      <>
                                        <span>{row.before[field] || '—'}</span> →{' '}
                                      </>
                                    )}
                                    {value || '—'}
                                  </li>
                                ))}
                            </ul>
                          )}
                          {row.conflict && (
                            <ul>
                              {Object.entries(row.conflict).map(([field, values]) => (
                                <li key={field}>
                                  <strong>{programSyncFields[field] || field}</strong>
                                  {values.previous !== undefined && (
                                    <>
                                      {' '}
                                      · Última versão sincronizada <span>{values.previous || '—'}</span>
                                    </>
                                  )}
                                  {' · Sistema '}
                                  <span>{values.system || '—'}</span>
                                  {' · Planilha '}
                                  <span>{values.sheet || '—'}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!rows.length && (
                <p>
                  {show === 'changes'
                    ? 'Nenhuma alteração pronta para aplicar.'
                    : show === 'conflicts'
                      ? 'Nenhum conflito de campos encontrado.'
                      : 'Nenhuma pendência encontrada.'}
                </p>
              )}
              <RecordsPagination
                label="Paginação da prévia da sincronização"
                {...window.pagination}
                loading={Boolean(busy)}
              />
            </div>
          </>
        )}
        <div className="confirmrow">
          <button type="button" disabled={Boolean(busy)} onClick={onClose}>
            Fechar
          </button>
          {preview && (
            <button
              type="button"
              className="primary"
              disabled={Boolean(busy) || (!preview.items.length && !preview.baseline)}
              onClick={() => request('commit')}
            >
              <Save size={15} /> {busy === 'commit' ? 'Sincronizando…' : 'Confirmar sincronização'}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
