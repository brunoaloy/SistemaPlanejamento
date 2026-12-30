import { useEffect, useState } from 'react';
import { API } from '../shared/api';
import { draftTime } from '../drafts';

type Fields = Record<string, string | string[]>;
const lifetime = 24 * 60 * 60 * 1000;
export function forgetForm(key: string) {
  try {
    sessionStorage.removeItem(key);
  } catch {
    /* armazenamento local indisponível */
  }
}
function loadDraft<T extends Fields>(key: string, fields: T): { at: number; fields: T } | null {
  try {
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (
      Number.isFinite(saved?.at) &&
      saved.at <= Date.now() &&
      Date.now() - saved.at < lifetime &&
      saved.fields
    ) {
      const entries = Object.keys(fields).map(k => [k, saved.fields[k]] as const);
      if (
        entries.every(([k, v]) =>
          Array.isArray(fields[k])
            ? Array.isArray(v) && v.every(x => typeof x === 'string')
            : typeof v === 'string'
        )
      )
        return { at: saved.at, fields: Object.fromEntries(entries) as T };
    }
    forgetForm(key);
  } catch {
    /* Sem acesso ao armazenamento, ainda é possível salvar no servidor. */
  }
  return null;
}

// A chave inclui conta, tipo, registro e versão. Só recebe campos operacionais editáveis.
export function FormDraft<T extends Fields>({
  name,
  dirty,
  fields,
  restore,
}: {
  name: string;
  dirty: boolean;
  fields: T;
  restore: (fields: T) => void;
}) {
  const [previous, setPrevious] = useState(() => loadDraft(name, fields));
  const [failure, setFailure] = useState(false);
  const encoded = JSON.stringify(fields);
  useEffect(() => {
    if (!dirty) return;
    try {
      sessionStorage.setItem(name, JSON.stringify({ at: Date.now(), fields: JSON.parse(encoded) }));
      setFailure(false);
    } catch {
      setFailure(true);
    }
  }, [name, dirty, encoded]);
  if (failure)
    return <p role="alert">Este navegador não conseguiu guardar o rascunho. Mantenha a janela aberta.</p>;
  if (previous && !dirty)
    return (
      <p className="draft-note" role="status">
        Há um rascunho de {draftTime(previous.at)} nesta aba.{' '}
        <button
          type="button"
          onClick={() => {
            restore(previous.fields);
            setPrevious(null);
          }}
        >
          Recuperar
        </button>{' '}
        <button
          type="button"
          onClick={() => {
            forgetForm(name);
            setPrevious(null);
          }}
        >
          Descartar
        </button>
      </p>
    );
  return dirty ? (
    <small className="draft-note">Rascunho nesta aba · salve para enviar ao sistema.</small>
  ) : null;
}

export function EditorStatus({ id, revision }: { id: number; revision: number }) {
  const [warning, change] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    let running = false;
    async function check() {
      if (document.hidden || running) return;
      running = true;
      try {
        const r = await fetch(API + '/api/program-services/selection', {
          method: 'POST',
          signal: controller.signal,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ids: [id], watch: true }),
        });
        if (!r.ok) throw new Error();
        const result = await r.json();
        if (!controller.signal.aborted)
          change(
            result.revision !== revision
              ? 'Esta ordem mudou. Confira a versão atual antes de salvar.'
              : result.other
                ? 'Outra pessoa abriu esta ordem para edição nos últimos 45 segundos. Combine a alteração com ela.'
                : ''
          );
      } catch {
        if (!controller.signal.aborted)
          change('Não foi possível conferir a versão da ordem. Mantenha a janela aberta.');
      } finally {
        running = false;
      }
    }
    void check();
    const timer = window.setInterval(check, 18000);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [id, revision]);
  return warning ? (
    <p className="draft-note" role="alert">
      {warning}
    </p>
  ) : null;
}
