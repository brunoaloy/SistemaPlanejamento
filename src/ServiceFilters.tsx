import {useEffect,useRef,useState} from 'react';
import {Bookmark,Trash2} from 'lucide-react';
import {isStringArray,useAccountPreference} from './accountPreferences';

type Selection={search:string;teams:string[];dates:string[];statuses:string[];origins:string[];planner:string;mine:boolean};
type Favorite=Selection&{name:string};
function valid(value:unknown):value is Favorite[]{
 return Array.isArray(value)&&value.length<=12&&value.every(v=>v&&typeof v.name==='string'&&typeof v.search==='string'
  &&typeof v.mine==='boolean'&&['','VP','OT'].includes(v.planner)&&[v.teams,v.dates,v.statuses,v.origins].every(isStringArray));
}

export default function ServiceFilters({current,onApply}:{current:Selection;onApply:(value:Selection)=>void}){
 const [list,setList]=useAccountPreference<Favorite[]>('planejamento.service-favorites',[],valid);
 const [editing,setEditing]=useState(false);
 const [name,setName]=useState('');
 const input=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(editing)input.current?.focus()},[editing]);
 function save(){
  const title=name.trim();
  if(!title||list.length>=12||list.some(item=>item.name===title))return;
  setList(previous=>[...previous,{...current,name:title}]);setName('');setEditing(false);
 }
 return <div className="svc-saved">
  {!editing&&<button type="button" disabled={list.length>=12} onClick={()=>setEditing(true)}><Bookmark size={14}/> Salvar filtros</button>}
  {editing&&<form onSubmit={event=>{event.preventDefault();save()}}>
   <input ref={input} value={name} maxLength={32} placeholder="Nome do filtro" aria-label="Nome do filtro" onChange={e=>setName(e.target.value)}/>
   <button disabled={!name.trim()||list.some(v=>v.name===name.trim())}>Salvar</button>
   <button type="button" onClick={()=>setEditing(false)}>Cancelar</button>
   {list.some(v=>v.name===name.trim())&&<small>Este nome já está em uso.</small>}
  </form>}
  {list.map(item=><span key={item.name}><button type="button" onClick={()=>onApply(item)}>{item.name}</button>
   <button aria-label={'Excluir filtro '+item.name} type="button" onClick={()=>{if(window.confirm('Excluir o filtro “'+item.name+'”?'))setList(old=>old.filter(v=>v.name!==item.name))}}><Trash2 size={13}/></button></span>)}
  <small>Alt + B para buscar · Alt + V para alternar a visualização</small>
 </div>
}
