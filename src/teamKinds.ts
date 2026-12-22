// O tipo da equipe vem da letra do código: RS-OSO-P001M é Poda.
const kinds:Record<string,string>={P:'Poda',V:'Linha viva',O:'Linha morta',T:'TAT'};
export const teamLetter=(code:string)=>/^RS-OSO-([A-Z])\d/.exec(code)?.[1]||'';
export const teamKind=(code:string)=>kinds[teamLetter(code)]||'';

// Mesma divisão do servidor: V e P com um programador, O e T com o outro. Quem tem os dois lados vê tudo.
export function plannerGroup(user?:{profile?:string|null;team_codes?:string[]}|null):''|'VP'|'OT'{
 if(user?.profile!=='planner')return '';
 const letters=new Set((user.team_codes||[]).map(teamLetter)),live=letters.has('V')||letters.has('P'),dead=letters.has('O')||letters.has('T');
 return live===dead?'':live?'VP':'OT';
}
// Os quatro primeiros passam a ordem para o outro programador; os demais mantêm.
export const RETURN_REASONS=['Sem acesso','Poste podre','Fio 6','Cabo 4 sem alma','Clima / Tempo','Falta de tempo em campo','Movido emergencial','Desligamento necessário','Sem material','Sem equipamento','Cesto duplo','Oficina mecânica','Carros no local','Outros motivos'];
