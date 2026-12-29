type Team = { code: string; category: string };

/** Equipes que ajudam nas extras sem ter linha no calendário: as do cadastro e as já usadas em demandas. */
export function outsideTeams(primary: string[], teams: Team[], used: string[]) {
  const registered = teams.filter(team => team.category === 'retorno').map(team => team.code);
  const known = used.map(code => (code || '').trim()).filter(code => /^RS-/.test(code));
  return Array.from(new Set([...registered, ...known])).filter(code => !primary.includes(code)).sort();
}

/** Linhas do calendário: só as equipes fixas; "Sem equipe" aparece quando há demanda com data. */
export const calendarRows = (fixed: string[], withExtras: Iterable<string>) => [
  ...fixed,
  ...(Array.from(withExtras).includes('') && !fixed.includes('') ? [''] : []),
];

export default function ExtraTeamOptions({
  primary,
  outside,
  current,
}: {
  primary: string[];
  outside: string[];
  current?: string;
}) {
  const others = current && !primary.includes(current) && !outside.includes(current) ? [current, ...outside] : outside;
  return (
    <>
      <optgroup label="Equipes do calendário">
        {primary.map(code => (
          <option key={code}>{code}</option>
        ))}
      </optgroup>
      {others.length > 0 && (
        <optgroup label="Outras equipes (não entram no calendário)">
          {others.map(code => (
            <option key={code}>{code}</option>
          ))}
        </optgroup>
      )}
    </>
  );
}
