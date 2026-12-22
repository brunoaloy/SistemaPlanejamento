import {useEffect,useRef,useState} from 'react';
import type {RefObject} from 'react';
import {SlidersHorizontal} from 'lucide-react';
import './tablePreferences.css';
import {useAccountPreference,isStringArray} from './accountPreferences';

type Preferences={hidden:string[];widths:Record<string,number>;pinned:number|null};
const initial:Preferences={hidden:[],widths:{},pinned:null};

export default function TablePreferences({root,storageKey,loading=false,essentialColumns}:{root:RefObject<HTMLDivElement>;storageKey:string;loading?:boolean;essentialColumns?:string[]}){
 const [columns,setColumns]=useState<string[]>([]);
 const [selected,setSelected]=useState('');
 const [prefs,setPrefs]=useAccountPreference(storageKey,initial,(value):value is Preferences=>{
  if(!value||typeof value!=='object')return false;
  const data=value as Partial<Preferences>;
  return isStringArray(data.hidden)&&!!data.widths&&typeof data.widths==='object'&&(data.pinned===null||Number.isInteger(data.pinned));
 });
 const prefsRef=useRef(prefs);
 prefsRef.current=prefs;
 function apply(){
  const table=root.current?.querySelector('table');
  const head=table?.tHead?.rows[0];
  if(!table||!head||Array.from(head.cells).some(cell=>cell.colSpan!==1))return;
  const headers=Array.from(head.cells);
  const labels=headers.map((cell,index)=>cell.querySelector('input[type=checkbox]')?'Seleção':(cell.getAttribute('data-column-label')||cell.querySelector('.header-column-trigger')?.childNodes[0]?.textContent?.trim()||cell.innerText.trim()||'Coluna '+(index+1)));
  const keys=labels.map((label,index)=>labels.indexOf(label)===index?label:label+' ('+(index+1)+')');
  setColumns(old=>old.length===keys.length&&old.every((value,index)=>value===keys[index])?old:keys);
  const cfg=prefsRef.current;
  const rows=Array.from(table.rows);
  const visible=keys.map((key,index)=>({key,index})).filter(({key})=>!cfg.hidden.includes(key));
  const pin=cfg.pinned===null?null:new Set(visible.slice(0,cfg.pinned).map(item=>item.index));
  rows.forEach(row=>{
   Array.from(row.cells).forEach((cell,index)=>{
    if(cell.colSpan!==1||!keys[index])return;
    const key=keys[index],hidden=cfg.hidden.includes(key),width=cfg.widths[key];
    cell.classList.toggle('table-pref-hidden',hidden);
    if(width){cell.style.width=width+'px';cell.style.minWidth=width+'px';cell.style.maxWidth=width+'px';cell.classList.add('table-pref-width')}
    else if(cell.classList.contains('table-pref-width')){cell.style.removeProperty('width');cell.style.removeProperty('min-width');cell.style.removeProperty('max-width');cell.classList.remove('table-pref-width')}
    cell.classList.toggle('table-pref-pin',pin?.has(index)===true);
    cell.classList.toggle('table-pref-unpin',pin!==null&&!pin.has(index));
   });
  });
  if(pin){
   let left=0;
   for(const index of pin){
    rows.forEach(row=>{const cell=row.cells[index];if(cell&&cell.colSpan===1)cell.style.setProperty('--column-left',left+'px')});
    left+=headers[index].getBoundingClientRect().width;
   }
  }
 }
 useEffect(()=>{
  const element=root.current;if(!element)return;
  apply();
  const observer=new MutationObserver(()=>apply());
  observer.observe(element,{childList:true,subtree:true,characterData:true});
  window.addEventListener('resize',apply);
  return ()=>{observer.disconnect();window.removeEventListener('resize',apply)};
 },[root]);
 useEffect(()=>{apply()},[prefs,storageKey]);
 const current=columns.includes(selected)?selected:columns[0]||'';
 return <div className="table-preferences">
   <details><summary><SlidersHorizontal size={15}/> Colunas e largura</summary>
    <div className="table-preferences-panel">
     <label>Fixar primeiras colunas <select value={prefs.pinned===null?'default':String(prefs.pinned)} onChange={event=>setPrefs(old=>({...old,pinned:event.target.value==='default'?null:Number(event.target.value)}))}><option value="default">Padrão da tabela</option><option value="0">Nenhuma</option>{[1,2,3].filter(count=>count<=columns.length).map(count=><option key={count} value={count}>{count}</option>)}</select></label>
     <div className="table-visibility-list">{columns.map(key=><label key={key}><input type="checkbox" checked={!prefs.hidden.includes(key)} disabled={key==='Seleção'||(!prefs.hidden.includes(key)&&columns.filter(column=>!prefs.hidden.includes(column)).length<=1)} onChange={event=>setPrefs(old=>({...old,hidden:event.target.checked?old.hidden.filter(item=>item!==key):[...old.hidden,key]}))}/>{key}</label>)}</div>
     {current&&<div className="table-width-settings"><label>Coluna<select value={current} onChange={event=>setSelected(event.target.value)}>{columns.map(key=><option key={key}>{key}</option>)}</select></label><label>Largura ({prefs.widths[current]||'auto'} px)<input type="range" min={64} max={600} step={8} value={prefs.widths[current]||144} onChange={event=>setPrefs(old=>({...old,widths:{...old.widths,[current]:Number(event.target.value)}}))}/><button type="button" onClick={()=>setPrefs(old=>{const widths={...old.widths};delete widths[current];return {...old,widths}})}>Largura automática</button></label></div>}
     <div className="table-preference-actions">{essentialColumns&&<button type="button" onClick={()=>setPrefs(old=>({...old,hidden:columns.filter(column=>!essentialColumns.includes(column))}))}>Visão essencial</button>}<button type="button" onClick={()=>setPrefs(initial)}>Restaurar padrão</button></div>
    </div>
   </details>
   {loading&&<div className="workspace-skeleton table-loading-skeleton" role="status" aria-label="Carregando registros"/>}
 </div>
}


export function ConfigurableTable({children,className,storageKey,loading=false}:{children:React.ReactNode;className:string;storageKey:string;loading?:boolean}){
 const root=useRef<HTMLDivElement>(null);
 return <><TablePreferences root={root} storageKey={'planejamento.columns.'+storageKey} loading={loading}/><div ref={root} className={className} tabIndex={0} aria-busy={loading}>{children}</div></>;
}
