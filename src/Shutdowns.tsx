import {useEffect,useState} from 'react';
import {ArrowRight,Zap} from 'lucide-react';
import {useAccountPreference} from './accountPreferences';

export type Shutdown={date:string;orders:string[];teams:string[];si:string;description:string};

// O texto da SI muitas vezes já começa com "SI" ou "Desligamento SI".
export const siLabel=(si:string)=>/\bSI\b/i.test(si)?si:`SI: ${si}`;

// Marca as outras equipes que participam do desligamento, além da principal.
export function ShutdownTeams({teams,primary,value,onChange}:{teams:string[];primary:string;value:string[];onChange:(teams:string[])=>void}){
 return <fieldset className="bulk-support-teams"><legend>Equipes do desligamento</legend>
  <small>{primary?`Além da ${primary}, marque`:'Marque'} as outras equipes que participam. Elas também recebem o aviso no dia.</small>
  <div className="bulk-support-options" role="group" aria-label="Outras equipes do desligamento">
   {teams.filter(code=>code!==primary).map(code=><label key={code}><input type="checkbox" checked={value.includes(code)} onChange={event=>onChange(event.target.checked?[...value,code]:value.filter(item=>item!==code))}/>{code}</label>)}
  </div>
 </fieldset>;
}

const isText=(value:unknown):value is string=>typeof value==='string';

// Aviso do dia. Sem desligamento, não mostra nada. No Meu dia fica fixo; nas outras telas some com "Ciente".
export default function ShutdownNotice({mine,pinned,onOpenDay}:{mine:string[];pinned:boolean;onOpenDay:(day:string)=>void}){
 const [data,setData]=useState<{date:string;items:Shutdown[]}|null>(null);
 const [seen,setSeen]=useAccountPreference('planejamento.shutdown-seen','',isText);
 useEffect(()=>{
  const controller=new AbortController();
  async function load(){
   try{const response=await fetch('/api/shutdowns/today',{signal:controller.signal});if(response.ok)setData(await response.json())}catch{/* tenta de novo no próximo minuto */}
  }
  void load();const timer=window.setInterval(()=>void load(),60000);
  return ()=>{controller.abort();window.clearInterval(timer)};
 },[pinned]);
 if(!data?.items.length)return null;
 // Uma equipe ou ordem nova no mesmo dia faz o aviso voltar.
 const signature=JSON.stringify([data.date,data.items.map(item=>[item.teams,item.orders])]);
 if(!pinned&&seen===signature)return null;
 return <section className="shutdown-notice" data-compact={pinned?undefined:true} role="alert"><Zap size={22} aria-hidden="true"/>
  <div><h2>{data.items.length===1?'Hoje tem desligamento':`Hoje tem ${data.items.length} desligamentos`}</h2>
   {data.items.map((item,index)=><p key={index}>{item.teams.map((code,position)=><span key={code}>{position>0&&', '}{mine.includes(code)?<b>{code}</b>:code}</span>)}{item.si?` · ${siLabel(item.si)}`:item.orders.length?` · Ordem ${item.orders.join(', ')}`:''}</p>)}
  </div>
  <div className="shutdown-notice-actions"><button type="button" onClick={()=>onOpenDay(data.date)}>Ver no calendário <ArrowRight size={15}/></button>{!pinned&&<button type="button" onClick={()=>setSeen(signature)}>Ciente</button>}</div>
 </section>;
}
