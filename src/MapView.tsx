import {useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {MapPinned,RefreshCw} from 'lucide-react';
import {br} from './calendarDates';
import './intelligence.css';

type Point={id:number;order:string;team:string;date:string;status:string;description:string;al:string;lat:number;lng:number;siga_status:string;siga_start:string;siga_end:string;siga_team:string;photos:{id:string;form:string}[]};
type MapData={points:Point[];total:number;missing:number;siga_synced_at:string|null};
const sigaGroup=(status:string)=>!status?'sem':status==='concluído'?'concluido':['iniciado','deslocamento'].includes(status)?'andamento':status==='pendente'?'pendente':'problema';
const sigaRing=(status:string)=>status==='concluído'?'#16a34a':['iniciado','deslocamento'].includes(status)?'#f59e0b':['cancelado','não concluído','nao concluido','suspenso'].includes(status)?'#dc2626':'#ffffff';
const palette=['#2563eb','#dc2626','#16a34a','#9333ea','#ea580c','#0891b2','#db2777','#65a30d','#7c3aed','#ca8a04','#0f766e','#be123c','#4f46e5','#15803d'];
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
function dateKey(date:Date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')}
function currentWeek(){const start=new Date();start.setDate(start.getDate()-(start.getDay()+6)%7);const end=new Date(start);end.setDate(start.getDate()+6);return {start:dateKey(start),end:dateKey(end)}}

export default function MapView({teams}:{teams:string[]}){
 const [range,setRange]=useState(currentWeek);
 const [team,setTeam]=useState('');
 const [sigaFilter,setSigaFilter]=useState('');
 const [data,setData]=useState<MapData|null>(null);
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const element=useRef<HTMLDivElement>(null);
 const map=useRef<L.Map|null>(null);
 const layer=useRef<L.LayerGroup|null>(null);
 const colors=Object.fromEntries(teams.map((code,index)=>[code,palette[index%palette.length]]));
 useEffect(()=>{
  if(!element.current)return;
  map.current=L.map(element.current).setView([-29.8,-50.1],9);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; OpenStreetMap'}).addTo(map.current);
  layer.current=L.layerGroup().addTo(map.current);
  return ()=>{map.current?.remove();map.current=null};
 },[]);
 const fitNext=useRef(true);
 const filters=useRef({range,team});filters.current={range,team};
 async function load(silent=false){
  if(!silent)setLoading(true);setError('');fitNext.current=!silent;
  try{
   const query=new URLSearchParams({...filters.current.range,team:filters.current.team});
   const response=await fetch('/api/map/services?'+query);
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao consultar o mapa.');
   setData(result);
  }catch(error){setError(error instanceof Error?error.message:'Falha ao consultar o mapa.')}
  finally{setLoading(false)}
 }
 useEffect(()=>{void load();const timer=window.setInterval(()=>void load(true),60000);return ()=>window.clearInterval(timer)},[]);
 useEffect(()=>{
  if(!map.current||!layer.current||!data)return;
  layer.current.clearLayers();
  const visible=data.points.filter(point=>!sigaFilter||sigaGroup(point.siga_status)===sigaFilter);
  for(const point of visible){
   const html=`<b>${escape(point.order)}</b><br>Equipe: <b>${escape(point.team)}</b><br>Programado para: <b>${br(point.date)}</b>`+
    (point.siga_status?`<br>SIGA: <b>${escape(point.siga_status)}</b>${point.siga_start?' · '+escape(point.siga_start)+(point.siga_end?'–'+escape(point.siga_end):''):''}`:'<br>SIGA: sem atividade sincronizada')+(point.status?`<br>Retorno no sistema: ${escape(point.status)}`:'')+(point.description?`<br><small>${escape(point.description)}${point.al?' · '+escape(point.al):''}</small>`:'');
   const photoCount=point.photos?.length?`<br>📷 ${point.photos.length} foto(s) do SIGA — clique para ver`:'';
   const gallery=point.photos?.length?'<div class="map-photos">'+point.photos.map(photo=>`<a href="/api/siga/photos/${encodeURIComponent(photo.id)}" target="_blank" rel="noopener"><img src="/api/siga/photos/${encodeURIComponent(photo.id)}" alt="Foto ${escape(photo.form)}" loading="lazy"><small>${escape(photo.form)}</small></a>`).join('')+'</div>':'';
   L.circleMarker([point.lat,point.lng],{radius:point.siga_status?8:7,weight:point.siga_status?4:2,color:sigaRing(point.siga_status),fillColor:colors[point.team]||'#475569',fillOpacity:.9})
    .bindTooltip(html+photoCount).bindPopup(html+gallery,{maxWidth:360}).addTo(layer.current);
  }
  if(fitNext.current&&visible.length)map.current.fitBounds(L.latLngBounds(visible.map(point=>[point.lat,point.lng] as [number,number])),{padding:[30,30],maxZoom:14});
 },[data,sigaFilter]);
 const shownTeams=[...new Set(data?.points.map(point=>point.team)||[])].sort();
 return <div className="intelligence-page">
  <section className="panel">
   <div className="panelhead"><div><h2><MapPinned size={19}/> Mapa de serviços programados</h2><p>Passe o mouse ou clique em um ponto para ver a equipe e a data programada.</p></div></div>
   <div className="intelligence-controls">
    <label>Início<input type="date" value={range.start} onChange={event=>setRange(previous=>({...previous,start:event.target.value}))}/></label>
    <label>Fim<input type="date" value={range.end} onChange={event=>setRange(previous=>({...previous,end:event.target.value}))}/></label>
    <label>Equipe<select value={team} onChange={event=>setTeam(event.target.value)}><option value="">Todas</option>{teams.map(code=><option key={code} value={code}>{code}</option>)}</select></label>
    <label>Status no SIGA<select value={sigaFilter} onChange={event=>{fitNext.current=true;setSigaFilter(event.target.value)}}><option value="">Todos</option><option value="concluido">Somente concluídas</option><option value="andamento">Iniciadas ou em deslocamento</option><option value="pendente">Pendentes</option><option value="problema">Canceladas ou não concluídas</option><option value="sem">Sem dado do SIGA</option></select></label>
    <button className="primary" disabled={loading||!range.start||!range.end||range.end<range.start} onClick={()=>void load()}><RefreshCw size={15}/> {loading?'Carregando…':'Atualizar mapa'}</button>
   </div>
   {error&&<p role="alert" className="warning">{error}</p>}
   {data&&<p className="muted">{sigaFilter?data.points.filter(point=>sigaGroup(point.siga_status)===sigaFilter).length+' de ':''}{data.points.length} serviço(s) no mapa{data.missing?` · ${data.missing} sem coordenadas na Base de dados`:''} · SIGA: {data.siga_synced_at?'última sincronização às '+new Date(data.siga_synced_at).toLocaleTimeString('pt-BR'):'ainda não sincronizado'} · atualiza a cada 1 minuto</p>}
   <div className="map-legend"><span><i style={{background:'#fff',border:'3px solid #16a34a'}}/>Concluído no SIGA</span><span><i style={{background:'#fff',border:'3px solid #f59e0b'}}/>Iniciado ou em deslocamento</span><span><i style={{background:'#fff',border:'3px solid #dc2626'}}/>Cancelado ou não concluído</span><span><i style={{background:'#fff',border:'1px solid #94a3b8'}}/>Pendente ou sem dado</span></div>
   {shownTeams.length>0&&<div className="map-legend">{shownTeams.map(code=><span key={code}><i style={{background:colors[code]||'#475569'}}/>{code}</span>)}</div>}
  </section>
  <section className="panel map-panel"><div ref={element} className="services-map" role="region" aria-label="Mapa de serviços"/></section>
 </div>;
}
