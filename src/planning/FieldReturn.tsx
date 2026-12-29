import { br } from '../calendarDates';
import type { Program } from './models';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** O que o campo informou: o retorno deste agendamento ou, se ainda não houver, o do anterior. */
export function fieldReturn(p: Program) {
  const own = !!p.status?.trim();
  const source = own ? p : p.last_return;
  if (!source) return null;
  const reason = same(source.reason || '', source.status || '') ? '' : (source.reason || '').trim();
  const observation = (source.observation || '').trim();
  if (!reason && !observation) return null;
  const when = own || !p.last_return?.scheduled_date ? '' : ' de ' + br(p.last_return.scheduled_date);
  return {
    label: own ? 'Retorno de campo' : 'Retorno anterior' + when,
    previous: !own,
    status: own ? '' : source.status,
    reason,
    observation,
  };
}

export default function FieldReturn({ program, compact }: { program: Program; compact?: boolean }) {
  const note = fieldReturn(program);
  if (!note) return null;
  const head = [note.status, note.reason].filter(Boolean).join(' · ');
  const full = note.label + ': ' + [head, note.observation].filter(Boolean).join(' · ');
  return (
    <span className="field-return" data-compact={compact || undefined} title={compact ? full : undefined}>
      {(!compact || note.previous) && <b>{note.label}</b>}
      {head && <span>{head}</span>}
      {note.observation && <q>{note.observation}</q>}
    </span>
  );
}
