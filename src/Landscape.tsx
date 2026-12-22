// Desenho decorativo do topo do Calendário: rede de distribuição e morros.
export default function Landscape(){
 return <svg className="landscape" viewBox="0 0 640 130" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" focusable="false">
  <path className="hill-far" d="M0 130C60 96 118 92 176 70c46-18 84-32 130-22 40 9 62 26 104 20 52-8 88-34 140-28 40 5 66 22 90 30v60z"/>
  <path className="hill-near" d="M0 130c70-22 150-30 236-24 92 6 150 2 232-8 70-8 122-4 172 6v26z"/>
  <g className="houses"><path className="wall" d="M196 104h44v16h-44zM330 108h52v14h-52z"/><path className="roof" d="M190 105l28-13 28 13zM323 109l33-14 33 14z"/></g>
  <g className="trees"><circle cx="128" cy="112" r="13"/><circle cx="146" cy="108" r="16"/><circle cx="164" cy="114" r="12"/><circle cx="286" cy="113" r="10"/><circle cx="300" cy="110" r="13"/><circle cx="516" cy="100" r="24"/><circle cx="548" cy="90" r="32"/><circle cx="590" cy="96" r="30"/><circle cx="622" cy="102" r="26"/></g>
  <g className="wires"><path d="M268 62C330 86 392 60 444 20M276 62c62 26 122 0 176-42M452 20c60 22 126 22 188 2M460 20c62 28 122 26 180 10"/></g>
  <g className="poles"><path d="M272 128V56M258 62h28M262 70h20"/><path d="M452 130V10M432 20h40M437 32h30"/></g>
 </svg>;
}
