import { useKept } from './shared/keep';
import {useEffect,useMemo,useRef,useState} from 'react';
import L from 'leaflet';
import {closeMap} from './closeMap';
import NetworkLayer from './NetworkLayer';
import {geoText,gps,kmlNote,noGpsBox,orderTags,type OrderSpot} from './orderTags';
import 'leaflet/dist/leaflet.css';
import {ArrowLeft,ClipboardList,RefreshCw,X} from 'lucide-react';
import {br} from './calendarDates';

// [ordem, área, tipo de equipe, situação, lat, lng, AL, serviço, última data, centavos, programador (0 linha viva e poda, 1 linha morta e TAT, 2 os dois)]
type Point=[string,number,number,number,number|null,number|null,string,number,string,number|null,number,string];
type Data={areas:string[];types:string[];services:string[];values:boolean;planners:{VP:string;OT:string};group:string;points:Point[]};
const kinds=[{name:'Não programadas',one:'Não programada',color:'#2f6fa8'},{name:'Reprogramar',one:'Reprogramar',color:'#d68a10'},{name:'Não executadas',one:'Não executada',color:'#b23a48'}];
const LIMIT=100;
const number=new Intl.NumberFormat('pt-BR');
const reais=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const title=(name:string)=>name.toLocaleLowerCase('pt-BR').replace(/(^|\s)\S/g,letter=>letter.toLocaleUpperCase('pt-BR')).replace(/\sD(a|e|o)\s/g,' d$1 ');
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const middle=(values:number[])=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];
type Group={area:number;points:Point[];counts:number[];cents:number;lat:number|null;lng:number|null;unplaced:number};
function group(area:number,points:Point[]):Group{
 const placed=points.filter(point=>point[4]!==null);
 return {area,points,counts:[0,1,2].map(kind=>points.filter(point=>point[3]===kind).length),cents:points.reduce((sum,point)=>sum+(point[9]||0),0),
  lat:placed.length?middle(placed.map(point=>point[4]!)):null,lng:placed.length?middle(placed.map(point=>point[5]!)):null,unplaced:points.length-placed.length};
}
function Bar({counts}:{counts:number[]}){const total=counts.reduce((sum,value)=>sum+value,0)||1;return <i className="area-bar" aria-hidden="true">{counts.map((value,kind)=>value>0&&<b key={kind} style={{width:value/total*100+'%',background:kinds[kind].color}}/>)}</i>}

export default function AreaMap({canPlan,onSchedule}:{canPlan:boolean;onSchedule:(orders:string[])=>void}){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 const [shown,setShown]=useKept('mapa.area.shown',[true,true,true]),[type,setType]=useKept('mapa.area.type',''),[owner,setOwner]=useKept('mapa.area.owner',''),[area,setArea]=useKept<number|null>('mapa.area.area',null),[chosen,setChosen]=useKept<string[]>('mapa.area.chosen',[]),[notice,setNotice]=useState('');
 const [board,setBoard]=useState<L.Map|null>(null);
 const element=useRef<HTMLDivElement>(null),map=useRef<L.Map|null>(null),layer=useRef<L.LayerGroup|null>(null),tags=useRef<ReturnType<typeof orderTags>|null>(null),lost=useRef<ReturnType<typeof noGpsBox>|null>(null);
 useEffect(()=>{
  const controller=new AbortController();setError('');
  fetch('/api/map/unscheduled',{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error||'Falha ao calcular as áreas.');setData(result);if(!revision)setOwner(result.group)})
   .catch(failure=>{if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Falha ao calcular as áreas.')});
  return ()=>controller.abort();
 },[revision]);
 useEffect(()=>{
  if(!element.current)return;
  const instance=L.map(element.current,{preferCanvas:true}).setView([-29.8,-50.1],9);map.current=instance;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(instance);
  layer.current=L.layerGroup().addTo(instance);tags.current=orderTags(instance);lost.current=noGpsBox(instance);setBoard(instance);
  return ()=>{closeMap(instance);map.current=null};
 },[]);
 const byType=useMemo(()=>data?data.points.filter(point=>(!type||data.types[point[2]]===type)&&(!owner||point[10]===2||point[10]===(owner==='VP'?0:1))):[],[data,type,owner]);
 const visible=useMemo(()=>byType.filter(point=>shown[point[3]]),[byType,shown]);
 const groups=useMemo(()=>{
  const areas=new Map<number,Point[]>();
  for(const point of visible){const list=areas.get(point[1]);if(list)list.push(point);else areas.set(point[1],[point])}
  return [...areas].map(([key,points])=>group(key,points)).sort((a,b)=>b.points.length-a.points.length);
 },[visible]);
 const current=area===null?null:groups.find(item=>item.area===area)||null;
 const kindTotals=[0,1,2].map(kind=>byType.filter(point=>point[3]===kind).length);
 const typeTotals=useMemo(()=>{const totals=new Map<string,number>();for(const point of data?.points||[]){const name=data!.types[point[2]];totals.set(name,(totals.get(name)||0)+1)}return [...totals].sort((a,b)=>b[1]-a[1])},[data]);
 const picked=useMemo(()=>new Set(chosen),[chosen]);
 function toggle(order:string){setNotice('');setChosen(list=>list.includes(order)?list.filter(item=>item!==order):list.length>=LIMIT?(setNotice(`O limite é de ${LIMIT} ordens por vez.`),list):[...list,order])}
 function openArea(next:number|null){setArea(next);setChosen([]);setNotice('')}
 function pickOnScreen(){
  if(!current||!map.current)return;
  const bounds=map.current.getBounds(),inside=current.points.filter(point=>point[4]!==null&&bounds.contains([point[4],point[5]!])).map(point=>point[0]);
  const next=[...new Set([...chosen,...inside])];
  setChosen(next.slice(0,LIMIT));setNotice(next.length>LIMIT?`Há ${number.format(next.length)} ordens na tela. Marquei as primeiras ${LIMIT}; aproxime o mapa para escolher melhor.`:'');
 }
 // Enquadra ao trocar de área ou filtro, mas não ao marcar ordens.
 useEffect(()=>{
  if(!map.current)return;
  const spots:[number,number][]=current?current.points.filter(point=>point[4]!==null&&Math.abs(point[4]-current.lat!)<.6&&Math.abs(point[5]!-current.lng!)<.6).map(point=>[point[4]!,point[5]!]):groups.filter(item=>item.lat!==null).map(item=>[item.lat!,item.lng!]);
  if(spots.length)map.current.fitBounds(L.latLngBounds(spots),{padding:[46,46],maxZoom:14});
 },[area,data,type]);
 useEffect(()=>{
  const target=layer.current;if(!target||!data)return;
  target.clearLayers();
  if(!current){
   tags.current?.set([]);
   const largest=Math.max(1,...groups.map(item=>item.points.length));
   for(const item of groups){
    if(item.lat===null)continue;
    const total=item.points.length,size=Math.round(38+46*Math.sqrt(total/largest));
    let from=0;const slices=item.counts.map((value,kind)=>{const start=from;from+=value/total*360;return `${kinds[kind].color} ${start}deg ${from}deg`}).join(',');
    L.marker([item.lat,item.lng!],{icon:L.divIcon({className:'area-bubble',html:`<span style="background:conic-gradient(${slices})"><b>${number.format(total)}</b></span>`,iconSize:[size,size],iconAnchor:[size/2,size/2]}),keyboard:true,zIndexOffset:-size*10,title:title(data.areas[item.area])})
     .bindTooltip(`<b>${escape(title(data.areas[item.area]))}</b><br>${item.counts.map((value,kind)=>value?`${number.format(value)} ${kinds[kind].name.toLowerCase()}`:'').filter(Boolean).join('<br>')}`).on('click',()=>openArea(item.area)).addTo(target);
   }
   return;
  }
  const labels:OrderSpot[]=[];
  for(const point of current.points){
   if(point[4]===null)continue;
   labels.push({lat:point[4],lng:point[5]!,color:kinds[point[3]].color,lines:[geoText(point[11])]});
   const on=picked.has(point[0]);
   L.circleMarker([point[4],point[5]!],{radius:on?9:6,weight:on?3:1.5,color:on?'#0f2f4d':'#fff',fillColor:kinds[point[3]].color,fillOpacity:.9})
    .bindTooltip(`<b>${escape(geoText(point[11]))}</b><br>${escape(point[0])} · ${kinds[point[3]].one}<br>${escape(data.services[point[7]]||'Sem descrição')}<br>${escape(data.types[point[2]])}${point[6]?' · AL '+escape(point[6]):''}${point[8]?'<br>Última data: '+br(point[8]):''}<br>GPS ${gps(point[4],point[5]!)}${kmlNote(point[11])}`)
    .on('click',()=>{if(canPlan)toggle(point[0])}).addTo(target);
  }
  tags.current?.set(labels);
 },[data,groups,current,picked,canPlan]);
 useEffect(()=>{
  if(!data)return;
  lost.current?.set((current?current.points:visible).filter(point=>point[4]===null).map(point=>({order:point[0],geo:point[11],picked:picked.has(point[0]),
   detail:[data.services[point[7]],!current&&title(data.areas[point[1]]),point[6]&&'AL '+point[6]].filter(Boolean).join(' · ')})),current&&canPlan?toggle:undefined);
 },[data,visible,current,picked,canPlan]);
 const feeders=useMemo(()=>{const totals=new Map<string,number>();for(const point of current?.points||[])totals.set(point[6]||'Sem AL',(totals.get(point[6]||'Sem AL')||0)+1);return [...totals].sort((a,b)=>b[1]-a[1]).slice(0,8)},[current]);
 return <div className="area-page">
  <div className="area-filters">
   {kinds.map((kind,index)=><button key={kind.name} type="button" aria-pressed={shown[index]} onClick={()=>setShown(list=>list.map((value,position)=>position===index?!value:value))}><i style={{background:kind.color}}/>{kind.name}<b>{number.format(kindTotals[index])}</b></button>)}
   {data&&<label>Programador<select value={owner} onChange={event=>setOwner(event.target.value)}><option value="">Todos</option><option value="VP">{data.planners.VP}</option><option value="OT">{data.planners.OT}</option></select></label>}
   <label>Tipo de equipe<select value={type} onChange={event=>setType(event.target.value)}><option value="">Todos</option>{typeTotals.map(([name,total])=><option key={name} value={name}>{name} ({number.format(total)})</option>)}</select></label>
   <button type="button" className="area-refresh" title="Calcular de novo" aria-label="Calcular de novo" onClick={()=>setRevision(value=>value+1)}><RefreshCw size={16}/></button>
  </div>
  {error&&<p role="alert" className="warning">{error}</p>}
  <div className="area-layout">
   <div ref={element} className="services-map area-map" role="region" aria-label="Mapa das áreas"/><NetworkLayer map={board} area={area!==null&&data?data.areas[area]:''}/>
   <aside className="area-list" aria-busy={!data}>
    {!data&&!error&&<p className="muted">Calculando as áreas…</p>}
    {data&&!current&&<><h2>{number.format(visible.length)} ordens em {groups.length} áreas</h2>
     <ul>{groups.map(item=><li key={item.area}><button type="button" onClick={()=>openArea(item.area)}><span>{title(data.areas[item.area])}</span><b>{number.format(item.points.length)}</b><Bar counts={item.counts}/>{data.values&&item.cents>0&&<small>{reais.format(item.cents/100)} em serviços</small>}</button></li>)}</ul></>}
    {data&&current&&<><button type="button" className="area-back" onClick={()=>openArea(null)}><ArrowLeft size={16}/> Todas as áreas</button>
     <h2>{title(data.areas[current.area])}</h2>
     <p className="area-total"><b>{number.format(current.points.length)}</b> ordens{data.values&&current.cents>0&&<> · {reais.format(current.cents/100)}</>}</p><Bar counts={current.counts}/>
     <dl>{current.counts.map((value,kind)=>value>0&&<div key={kind}><dt><i style={{background:kinds[kind].color}}/>{kinds[kind].name}</dt><dd>{number.format(value)}</dd></div>)}</dl>
     <h3>Alimentadores com mais ordens</h3><dl>{feeders.map(([name,total])=><div key={name}><dt>{name}</dt><dd>{number.format(total)}</dd></div>)}</dl>
     {current.unplaced>0&&<p className="muted">{number.format(current.unplaced)} sem GPS: veja no quadro “SEM GPS” do mapa.</p>}
     {canPlan&&<div className="area-pick">{notice&&<p role="status">{notice}</p>}
      {!chosen.length?<p className="muted">Clique nas ordens do mapa para escolher as que quer programar.</p>:<p><b>{chosen.length}</b> {chosen.length===1?'ordem escolhida':'ordens escolhidas'} <button type="button" className="svc-clear" onClick={()=>{setChosen([]);setNotice('')}}><X size={14}/> Limpar</button></p>}
      <button type="button" onClick={pickOnScreen}>Escolher as que estão na tela</button>
      <button type="button" className="primary" disabled={!chosen.length} onClick={()=>onSchedule(chosen)}><ClipboardList size={16}/> Programar {chosen.length||''}</button></div>}
    </>}
   </aside>
  </div>
 </div>;
}
