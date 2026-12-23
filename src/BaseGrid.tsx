import {memo,useCallback,useEffect,useRef,useState} from 'react';

type Cell={row:number;col:number};
type Area={top:number;bottom:number;left:number;right:number};
const area=(a:Cell,b:Cell):Area=>({top:Math.min(a.row,b.row),bottom:Math.max(a.row,b.row),left:Math.min(a.col,b.col),right:Math.max(a.col,b.col)});

// Só a linha que mudou é redesenhada: a grade pode ter centenas de linhas coladas.
const Row=memo(function Row({row,index,headers,from,to,onType}:{row:string[];index:number;headers:string[];from:number;to:number;onType:(cell:Cell,value:string)=>void}){
 return <tr><th className="rownum" data-row={index} title="Selecionar a linha">{index+1}</th>{headers.map((header,col)=><td key={header} data-row={index} data-col={col} className={col>=from&&col<=to?'grid-selected':undefined}><input aria-label={`${header}, linha ${index+1}`} value={row[col]??''} onChange={event=>onType({row:index,col},event.target.value)}/></td>)}</tr>;
});

// Grade do cadastro em massa: seleciona como no Excel (arrastar, Shift, cabeçalho) e cola um valor em toda a seleção.
export default function BaseGrid({headers,rows,onRows,onNotice}:{headers:string[];rows:string[][];onRows:(change:(old:string[][])=>string[][])=>void;onNotice:(message:string)=>void}){
 const [anchor,setAnchor]=useState<Cell>({row:0,col:0}),[head,setHead]=useState<Cell>({row:0,col:0}),dragging=useRef(false),root=useRef<HTMLDivElement>(null);
 const selected=area(anchor,head),many=selected.top!==selected.bottom||selected.left!==selected.right;
 useEffect(()=>{const stop=()=>{dragging.current=false};window.addEventListener('mouseup',stop);return ()=>window.removeEventListener('mouseup',stop)},[]);
 // A referência mantém as linhas memorizadas mesmo quando a tela de cima redesenha.
 const change=useRef(onRows);change.current=onRows;
 const type=useCallback((cell:Cell,value:string)=>{setAnchor(cell);setHead(cell);change.current(old=>old.map((row,index)=>index===cell.row?headers.map((_,col)=>col===cell.col?value:row[col]??''):row))},[headers]);
 const cellOf=(target:EventTarget)=>{const element=target instanceof Element?target.closest<HTMLElement>('td[data-col]'):null;return element?{row:Number(element.dataset.row),col:Number(element.dataset.col)}:null};
 const focus=(cell:Cell)=>root.current?.querySelector<HTMLInputElement>(`td[data-row="${cell.row}"][data-col="${cell.col}"] input`)?.focus({preventScroll:true});
 // O foco vem antes: focar uma célula desfaz a seleção anterior.
 function select(from:Cell,to:Cell){focus(from);setAnchor(from);setHead(to)}
 function down(event:React.MouseEvent){
  if(event.button)return;
  const target=event.target as Element,number=target.closest<HTMLElement>('tbody th'),title=target.closest<HTMLElement>('thead th[data-col]'),last=headers.length-1;
  if(number){event.preventDefault();const row=Number(number.dataset.row);select({row:event.shiftKey?anchor.row:row,col:0},{row,col:last});return}
  // A coluna inteira vai só até a última linha preenchida, para não criar linhas sem ordem.
  if(title){event.preventDefault();const col=Number(title.dataset.col),filled=rows.reduce((end,row,index)=>row.some(value=>value.trim())?index:end,-1);select({row:0,col:event.shiftKey?anchor.col:col},{row:filled<0?rows.length-1:filled,col});return}
  const cell=cellOf(target);if(!cell)return;
  if(event.shiftKey){event.preventDefault();select(anchor,cell);return}
  dragging.current=true;setAnchor(cell);setHead(cell);
 }
 function over(event:React.MouseEvent){
  if(!dragging.current)return;
  const cell=cellOf(event.target);if(!cell||cell.row===head.row&&cell.col===head.col)return;
  setHead(cell);
 }
 function paste(event:React.ClipboardEvent){
  const text=event.clipboardData.getData('text');if(!text||!many&&!/[\t\n]/.test(text))return;
  event.preventDefault();
  // Só a quebra final do Excel sai; linha vazia no meio continua, senão os valores sobem de linha.
  const matrix=text.replace(/\r/g,'').replace(/\n$/,'').split('\n').map(line=>line.split('\t').map(value=>value.trim())),width=Math.max(...matrix.map(line=>line.length));
  const height=selected.bottom-selected.top+1,columns=selected.right-selected.left+1,fill=many&&height%matrix.length===0&&columns%width===0;
  const tall=fill?height:matrix.length,wide=fill?columns:width;
  onRows(old=>{
   const next=old.map(row=>headers.map((_,col)=>row[col]??''));
   for(let r=0;r<tall;r++)for(let c=0;c<wide;c++){
    const row=selected.top+r,col=selected.left+c;if(col>=headers.length)continue;
    while(next.length<=row)next.push(Array(headers.length).fill(''));
    next[row][col]=matrix[r%matrix.length][c%width]??'';
   }
   return next;
  });
  onNotice(fill?`${(tall*wide).toLocaleString('pt-BR')} células preenchidas.`:`${matrix.length} linha(s) colada(s) na grade.`);
 }
 function copy(event:React.ClipboardEvent){
  if(!many)return;
  event.preventDefault();event.clipboardData.setData('text/plain',rows.slice(selected.top,selected.bottom+1).map(row=>headers.slice(selected.left,selected.right+1).map((_,col)=>row[selected.left+col]??'').join('\t')).join('\n'));
 }
 function key(event:React.KeyboardEvent){
  if(many&&event.key==='Tab'){setHead(anchor);return}
  if(!many||event.key!=='Delete'&&event.key!=='Backspace')return;
  event.preventDefault();
  onRows(old=>old.map((row,index)=>index<selected.top||index>selected.bottom?row:headers.map((_,col)=>col>=selected.left&&col<=selected.right?'':row[col]??'')));
 }
 return <div className="base-grid-wrap" ref={root} data-many={many||undefined} onMouseDown={down} onMouseOver={over} onPaste={paste} onCopy={copy} onKeyDown={key}
   onFocus={event=>{const cell=cellOf(event.target);if(cell&&!dragging.current&&!many){setAnchor(cell);setHead(cell)}}}>
  <table className="base-grid"><thead><tr><th className="rownum">#</th>{headers.map((header,col)=><th key={header} data-col={col} title={header+' (clique para selecionar a coluna)'}>{String.fromCharCode(65+col)} · {header}</th>)}</tr></thead>
   <tbody>{rows.map((row,index)=>{const inside=index>=selected.top&&index<=selected.bottom;return <Row key={index} row={row} index={index} headers={headers} from={inside?selected.left:-1} to={inside?selected.right:-2} onType={type}/>})}</tbody></table></div>;
}
