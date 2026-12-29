import { useKept } from './shared/keep';
import {useState} from 'react';
import MapView from './MapView';
import AreaMap from './AreaMap';
import ExtraMap from './ExtraMap';
import HeaderSlot from './HeaderSlot';
import type {Submit} from './SmartPlanning';

export default function MapSection({teams,initialDate,initialTeam,canPlan,submit,onChanged,onSchedule}:{teams:string[];initialDate?:string;initialTeam?:string;canPlan:boolean;submit:Submit;onChanged:()=>void;onSchedule:(orders:string[])=>void}){
 const [view,setView]=useKept<'day'|'areas'|'extras'>('mapa.view','day');
 return <>
  <HeaderSlot><nav className="svc-tabs map-tabs" aria-label="Visão do mapa">
   <button type="button" aria-pressed={view==='day'} onClick={()=>setView('day')}>Serviços do dia</button>
   <button type="button" aria-pressed={view==='areas'} onClick={()=>setView('areas')}>Falta programar por área</button>
   <button type="button" aria-pressed={view==='extras'} onClick={()=>setView('extras')}>Demandas extras</button>
  </nav></HeaderSlot>
  {view==='day'?<MapView teams={teams} initialDate={initialDate} initialTeam={initialTeam} canPlan={canPlan} submit={submit} onChanged={onChanged}/>:view==='extras'?<ExtraMap/>:<AreaMap canPlan={canPlan} onSchedule={onSchedule}/>}
 </>;
}
