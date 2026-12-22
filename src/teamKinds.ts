// O tipo da equipe vem da letra do código: RS-OSO-P001M é Poda.
const kinds:Record<string,string>={P:'Poda',V:'Linha viva',O:'Linha morta',T:'TAT'};
export const teamLetter=(code:string)=>/^RS-OSO-([A-Z])\d/.exec(code)?.[1]||'';
export const teamKind=(code:string)=>kinds[teamLetter(code)]||'';
