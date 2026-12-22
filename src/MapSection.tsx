import {useState} from 'react';
import MapView from './MapView';
import AreaMap from './AreaMap';

export default function MapSection({teams,initialDate,initialTeam,canPlan,onSchedule}:{teams:string[];initialDate?:string;initialTeam?:string;canPlan:boolean;onSchedule:(orders:string[])=>void}){
 const [view,setView]=useState<'day'|'areas'>('day');
 return <>
  <nav className="svc-tabs map-tabs" aria-label="Visão do mapa">
   <button type="button" aria-pressed={view==='day'} onClick={()=>setView('day')}>Serviços do dia</button>
   <button type="button" aria-pressed={view==='areas'} onClick={()=>setView('areas')}>Falta programar por área</button>
  </nav>
  {view==='day'?<MapView teams={teams} initialDate={initialDate} initialTeam={initialTeam} canPlan={canPlan}/>:<AreaMap canPlan={canPlan} onSchedule={onSchedule}/>}
 </>;
}
