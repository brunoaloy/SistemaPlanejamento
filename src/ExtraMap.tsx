import { useKept } from './shared/keep';
import {useEffect,useMemo,useRef,useState} from 'react';
import L from 'leaflet';
import {Activity,Map as MapIcon,RefreshCw} from 'lucide-react';
import {closeMap} from './closeMap';
import NetworkLayer from './NetworkLayer';
import {geoText,gps,noGpsBox,orderTags} from './orderTags';
import {br} from './calendarDates';
import {defect,exact,repeated,waiting,type ExtraPoint} from './extraPlaces';
import 'leaflet/dist/leaflet.css';
import './intelligence.css';

const tones={Pendente:'#d68a10',Reprogramada:'#b23a48',Executado:'#2f6fa8'} as Record<string,string>;
const places={sheet:'Coordenada da planilha',pole:'Posição do poste',near:'Aproximado: posição do equipamento, não do defeito',check:'Confira: a planilha e o poste indicam lugares diferentes','':'Sem localização'};
const number=new Intl.NumberFormat('pt-BR');
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
const short=(team:string)=>team.replace('RS-OSO-','');
const geo=(item:ExtraPoint)=>geoText(item.busbar.replace(/^GEOS?\s*/i,''));
const count=(items:ExtraPoint[],name:(item:ExtraPoint)=>string)=>{const totals=new Map<string,number>();for(const item of items)totals.set(name(item),(totals.get(name(item))||0)+1);return [...totals].sort((a,b)=>b[1]-a[1])};
const ago=(days:number)=>{const day=new Date();day.setDate(day.getDate()-days);return [day.getFullYear(),String(day.getMonth()+1).padStart(2,'0'),String(day.getDate()).padStart(2,'0')].join('-')};
const card=(item:ExtraPoint)=>`<b>${escape(item.anomaly_description||'Sem descrição')}</b><br>${escape(item.occurrence||'Sem ocorrência')}<br>${escape(item.status)}${item.team_code?' · '+escape(short(item.team_code)):''}${item.date?' · '+br(item.date):''}<br>${escape(geo(item))}${item.al?' · AL '+escape(item.al):''}${item.component_no?' · '+escape(item.component_no):''}${item.locality?'<br>'+escape(item.locality):''}<br>GPS ${gps(item.lat!,item.lng!)}<br><i>${places[item.place]}</i>`;

/** Demandas extras no mapa: o que falta fazer e onde a rede mais dá problema. */
export default function ExtraMap(){
 const [items,setItems]=useState<ExtraPoint[]|null>(null),[error,setError]=useState(''),[revision,setRevision]=useState(0),[noSheet,setNoSheet]=useState(false);
 const [history,setHistory]=useKept('mapa.extras.history',false),[heat,setHeat]=useKept('mapa.extras.heat',true),[days,setDays]=useKept('mapa.extras.days','0'),[kind,setKind]=useKept('mapa.extras.kind',''),[feeder,setFeeder]=useKept('mapa.extras.feeder',''),[zoom,setZoom]=useState(9);
 const [board,setBoard]=useState<L.Map|null>(null);
 const element=useRef<HTMLDivElement>(null),map=useRef<L.Map|null>(null),layer=useRef<L.LayerGroup|null>(null),tags=useRef<ReturnType<typeof orderTags>|null>(null),lost=useRef<ReturnType<typeof noGpsBox>|null>(null);
 useEffect(()=>{
  const controller=new AbortController();setError('');
  fetch('/api/map/extras',{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error||'Falha ao abrir as demandas extras.');setItems(result.items);setNoSheet(!result.sheet)})
   .catch(failure=>{if(!controller.signal.aborted)setError(failure instanceof Error?failure.message:'Falha ao abrir as demandas extras.')});
  return ()=>controller.abort();
 },[revision]);
 useEffect(()=>{
  if(!element.current)return;
  const instance=L.map(element.current,{preferCanvas:true}).setView([-29.8,-50.1],9);map.current=instance;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(instance);
  layer.current=L.layerGroup().addTo(instance);tags.current=orderTags(instance);lost.current=noGpsBox(instance,['demanda','demandas']);
  instance.on('zoomend',()=>setZoom(instance.getZoom()));setBoard(instance);
  return ()=>{closeMap(instance);map.current=null};
 },[]);
 const scope=useMemo(()=>(items||[]).filter(item=>history?days==='0'||item.date>=ago(Number(days)):waiting(item)),[items,history,days]);
 const kinds=useMemo(()=>count(scope,item=>defect(item.anomaly_description)),[scope]);
 const feeders=useMemo(()=>count(scope.filter(item=>item.al),item=>item.al),[scope]);
 const visible=useMemo(()=>scope.filter(item=>(!kind||defect(item.anomaly_description)===kind)&&(!feeder||item.al===feeder)),[scope,kind,feeder]);
 const spots=useMemo(()=>repeated(visible),[visible]);
 const placed=useMemo(()=>visible.filter(item=>item.lat!==null),[visible]),near=placed.filter(item=>!exact(item)).length,heated=history&&heat;
 useEffect(()=>{
  if(!map.current||!placed.length)return;
  // Um ponto digitado errado não pode afastar o mapa de todos os outros.
  const middle=(list:number[])=>[...list].sort((a,b)=>a-b)[Math.floor(list.length/2)],lat=middle(placed.map(item=>item.lat!)),lng=middle(placed.map(item=>item.lng!));
  map.current.fitBounds(L.latLngBounds(placed.filter(item=>Math.abs(item.lat!-lat)<1.3&&Math.abs(item.lng!-lng)<1).map(item=>[item.lat!,item.lng!] as [number,number])),{padding:[36,36],maxZoom:14});
 },[placed]);
 useEffect(()=>{
  const target=layer.current;if(!target||!map.current)return;
  target.clearLayers();
  if(heated){
   const cells=new Map<string,{lat:number;lng:number;count:number}>();
   for(const item of placed){
    const pixel=map.current.project([item.lat!,item.lng!],zoom),key=Math.floor(pixel.x/64)+'|'+Math.floor(pixel.y/64),cell=cells.get(key)||{lat:0,lng:0,count:0};
    cell.lat+=item.lat!;cell.lng+=item.lng!;cell.count++;cells.set(key,cell);
   }
   const top=Math.max(1,...[...cells.values()].map(cell=>cell.count));
   for(const cell of [...cells.values()].sort((a,b)=>b.count-a.count)){
    const center:[number,number]=[cell.lat/cell.count,cell.lng/cell.count],share=cell.count/top,color=share>.5?'#dc2626':share>.2?'#f59e0b':'#16a34a',size=Math.round(26+30*Math.sqrt(share));
    L.marker(center,{icon:L.divIcon({className:'extra-heat',html:`<span style="background:${color}">${number.format(cell.count)}</span>`,iconSize:[size,size]}),title:`${number.format(cell.count)} demandas nesta região`})
     .on('click',()=>map.current?.setView(center,Math.min(18,zoom+2))).addTo(target);
   }
  }else for(const item of [...placed].reverse())L.circleMarker([item.lat!,item.lng!],exact(item)?{radius:7,weight:1.5,color:'#fff',fillColor:tones[item.status]||'#475569',fillOpacity:.92}:{radius:7,weight:2.5,dashArray:'3 3',color:tones[item.status]||'#475569',fillColor:'#fff',fillOpacity:.75})
   .bindPopup(card(item)).bindTooltip(`<b>${escape(item.anomaly_description||'Sem descrição')}</b><br>${escape(item.occurrence)}`).addTo(target);
  tags.current?.set(heated?[]:placed.map(item=>({lat:item.lat!,lng:item.lng!,color:tones[item.status]||'#475569',lines:[geo(item)]})));
 },[placed,heated,zoom]);
 useEffect(()=>{lost.current?.set(visible.filter(item=>item.lat===null).map(item=>({order:item.occurrence||'Sem ocorrência',geo:item.busbar.replace(/^GEOS?\s*/i,''),detail:[item.anomaly_description,item.al&&'AL '+item.al,item.component_no,item.locality].filter(Boolean).join(' · ')})))},[visible]);
 function go(lat:number,lng:number){setHeat(false);map.current?.setView([lat,lng],17);element.current?.scrollIntoView({block:'nearest'})}
 function change(next:boolean){setHistory(next);setHeat(true);setKind('');setFeeder('')}
 return <div className="area-page extra-map">
  <div className="area-filters">
   <div className="calendar-view-switch" role="group" aria-label="O que mostrar"><button type="button" aria-pressed={!history} onClick={()=>change(false)}>Pendentes</button><button type="button" aria-pressed={history} onClick={()=>change(true)}>Histórico</button></div>
   {history&&<div className="calendar-view-switch" role="group" aria-label="Forma do mapa"><button type="button" aria-pressed={heat} onClick={()=>setHeat(true)}><Activity size={15}/> Calor</button><button type="button" aria-pressed={!heat} onClick={()=>setHeat(false)}><MapIcon size={15}/> Pontos</button></div>}
   {history&&<label>Período<select value={days} onChange={event=>setDays(event.target.value)}><option value="0">Tudo</option><option value="30">Últimos 30 dias</option><option value="90">Últimos 90 dias</option><option value="180">Últimos 6 meses</option></select></label>}
   <label>Defeito<select value={kind} onChange={event=>setKind(event.target.value)}><option value="">Todos</option>{kind&&!kinds.some(([name])=>name===kind)&&<option>{kind}</option>}{kinds.map(([name,total])=><option key={name} value={name}>{name} ({number.format(total)})</option>)}</select></label>
   <label>Alimentador<select value={feeder} onChange={event=>setFeeder(event.target.value)}><option value="">Todos</option>{feeder&&!feeders.some(([name])=>name===feeder)&&<option>{feeder}</option>}{feeders.map(([name,total])=><option key={name} value={name}>{name} ({number.format(total)})</option>)}</select></label>
   <button type="button" className="area-refresh" title="Atualizar" aria-label="Atualizar" onClick={()=>setRevision(value=>value+1)}><RefreshCw size={16}/></button>
  </div>
  {error&&<p role="alert" className="warning">{error}</p>}
  {noSheet&&<p role="status" className="warning">A planilha de acionamentos não respondeu. As posições vieram só dos postes e dos equipamentos.</p>}
  <div className="area-layout">
   <div ref={element} className="services-map area-map" role="region" aria-label="Mapa das demandas extras"/><NetworkLayer map={board} area=""/>
   <aside className="area-list" aria-busy={!items}>
    {!items&&!error&&<p className="muted">Localizando as demandas…</p>}
    {items&&<><h2>{number.format(visible.length)} {visible.length===1?'demanda':'demandas'}{history?'':visible.length===1?' pendente':' pendentes'}</h2>
     <dl>{count(visible,item=>item.status).map(([name,total])=><div key={name}><dt><i style={{background:tones[name]||'#475569'}}/>{name||'Sem status'}</dt><dd>{number.format(total)}</dd></div>)}</dl>
     <h3>Localização</h3>
     <dl><div><dt><i style={{background:'#64748b'}}/>No ponto certo</dt><dd>{number.format(placed.length-near)}</dd></div>
      <div><dt><i className="extra-near"/>Aproximadas</dt><dd>{number.format(near)}</dd></div>
      <div><dt>Sem localização</dt><dd>{number.format(visible.length-placed.length)}</dd></div></dl>
     {spots.length>0&&<><h3>Lugares com mais de uma ocorrência</h3><ul>{spots.slice(0,10).map(spot=><li key={spot.lat+'|'+spot.lng}><button type="button" onClick={()=>go(spot.lat,spot.lng)}><span>{geo(spot.items[0])}{spot.items[0].al&&' · '+spot.items[0].al}</span><b>{spot.events}</b><small>{[...new Set(spot.items.map(item=>defect(item.anomaly_description)))].join(', ')}</small></button></li>)}</ul></>}
     {!history&&<><h3>Lista</h3><ul>{placed.map(item=><li key={item.id}><button type="button" onClick={()=>go(item.lat!,item.lng!)}><span>{item.anomaly_description||'Sem descrição'}</span><small>{[item.al&&'AL '+item.al,geo(item),!exact(item)&&'aproximado'].filter(Boolean).join(' · ')}</small></button></li>)}</ul></>}
     {history&&<><h3>Alimentadores com mais demandas</h3><dl>{count(visible.filter(item=>item.al),item=>item.al).slice(0,8).map(([name,total])=><div key={name}><dt>{name}</dt><dd>{number.format(total)}</dd></div>)}</dl></>}
    </>}
   </aside>
  </div>
 </div>;
}
