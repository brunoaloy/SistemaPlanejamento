import {useEffect,useRef,useState} from 'react';
import L from 'leaflet';
import NetworkLayer from './NetworkLayer';
import {geoText,gps,kmlNote,noGpsBox,orderTags} from './orderTags';
import 'leaflet/dist/leaflet.css';
import Fold from './mobile/Fold';
import {useMobile} from './mobile/useMobile';
import {closeMap} from './closeMap';
import {MapPinned,RefreshCw,Map as MapIcon,Activity,Route,Save,ExternalLink} from 'lucide-react';
import {br} from './calendarDates';
import type {Submit} from './SmartPlanning';
import './intelligence.css';

type Point={id:number;order:string;team:string;date:string;status:string;description:string;al:string;geo:string;lat:number;lng:number;siga_status:string;siga_start:string;siga_end:string;siga_team:string;siga_activity_count?:number;photos:{id:string;form:string}[]};
type MapData={points:Point[];total:number;missing:number;no_gps:{order:string;team:string;date:string;geo:string;al:string;description:string}[];siga_synced_at:string|null};
const sigaGroup=(status:string)=>!status?'sem':status==='concluído'?'concluido':['iniciado','deslocamento'].includes(status)?'andamento':status==='pendente'?'pendente':'problema';
const sigaRing=(status:string)=>status==='concluído'?'#16a34a':['iniciado','deslocamento'].includes(status)?'#f59e0b':['cancelado','não concluído','nao concluido','suspenso'].includes(status)?'#dc2626':'#ffffff';
const palette=['#2563eb','#dc2626','#16a34a','#9333ea','#ea580c','#0891b2','#db2777','#65a30d','#7c3aed','#ca8a04','#0f766e','#be123c','#4f46e5','#15803d'];
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
function dateKey(date:Date){return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')}
type RoutePreview={ids:number[];revisions:Record<string,number>;located:number;missing:number;before_km:number;after_km:number};
type Near={order:string;lat:number;lng:number;geo:string;al:string;priority:string;description:string;kind:number;reason:string;last_date:string;meters:number};
type NearData={team:string;date:string;stops:number;total:number;items:Near[]};
type MapMode='points'|'heat'|'route';

export default function MapView({teams,initialDate,initialTeam,canPlan=false,submit,onChanged}:{teams:string[];initialDate?:string;initialTeam?:string;canPlan?:boolean;submit?:Submit;onChanged?:()=>void}){
 const mobile=useMobile();
 const [range,setRange]=useState(()=>{const day=initialDate||dateKey(new Date());return {start:day,end:day}});
 const [mode,setMode]=useState<MapMode>('points');
 const [route,setRoute]=useState<RoutePreview|null>(null);
 const [routeBusy,setRouteBusy]=useState(false);
 const [routeMessage,setRouteMessage]=useState('');
 const [mapZoom,setMapZoom]=useState(9);
 const [tileError,setTileError]=useState(false);
 const [search,setSearch]=useState('');
 const [onlyPhotos,setOnlyPhotos]=useState(false);
 const divergent=(point:Point)=>sigaGroup(point.siga_status)==='concluido'&&point.status!=='Executado';
 const matches=(point:Point)=>(!sigaFilter||(sigaFilter==='divergente'?divergent(point):sigaFilter==='sem-foto'?sigaGroup(point.siga_status)==='concluido'&&!point.photos?.length:sigaGroup(point.siga_status)===sigaFilter))&&(!onlyPhotos||!!point.photos?.length)&&(!search.trim()||point.order.includes(search.trim()));
 const [team,setTeam]=useState(initialTeam||'');
 const [sigaFilter,setSigaFilter]=useState('');
 const [viewer,setViewer]=useState<{photos:string[];index:number;title:string}|null>(null);
 useEffect(()=>{if(!viewer)return;const close=(event:KeyboardEvent)=>{if(event.key==='Escape')setViewer(null)};window.addEventListener('keydown',close);return ()=>window.removeEventListener('keydown',close)},[viewer]);
 const [data,setData]=useState<MapData|null>(null);
 const [nearOn,setNearOn]=useState(false),[radius,setRadius]=useState('1'),[near,setNear]=useState<NearData|null>(null),[nearBusy,setNearBusy]=useState(false),[nearError,setNearError]=useState(''),[picked,setPicked]=useState<Set<string>>(new Set());
 const [error,setError]=useState('');
 const [loading,setLoading]=useState(false);
 const element=useRef<HTMLDivElement>(null);
 const map=useRef<L.Map|null>(null);
 const [board,setBoard]=useState<L.Map|null>(null);
 const layer=useRef<L.LayerGroup|null>(null);
 const tags=useRef<ReturnType<typeof orderTags>|null>(null),lost=useRef<ReturnType<typeof noGpsBox>|null>(null);

 const colors=Object.fromEntries(teams.map((code,index)=>[code,palette[index%palette.length]]));
 useEffect(()=>{
  if(!element.current)return;
  map.current=L.map(element.current).setView([-29.8,-50.1],9);
  const instance=map.current;
  const street=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{
   maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
  });
  street.on('tileerror',()=>setTileError(true)).addTo(instance);
  instance.on('zoomend',()=>setMapZoom(instance.getZoom()));
  layer.current=L.layerGroup().addTo(map.current);tags.current=orderTags(instance);lost.current=noGpsBox(instance);setBoard(instance);
  const container=element.current;
  const openPhoto=(event:MouseEvent)=>{
   const link=(event.target as HTMLElement).closest('.map-photos a') as HTMLAnchorElement|null;
   if(!link||!link.parentElement)return;
   event.preventDefault();event.stopPropagation();
   const links=[...link.parentElement.querySelectorAll('a')];
   setViewer({photos:links.map(item=>item.getAttribute('href')||''),index:links.indexOf(link),title:link.dataset.title||''});
  };
  container.addEventListener('click',openPhoto,true);
  return ()=>{container.removeEventListener('click',openPhoto,true);closeMap(map.current);map.current=null};
 },[]);
 const fitNext=useRef(true);
 const filters=useRef({range,team});filters.current={range,team};
 const requestRef=useRef<AbortController|null>(null);
 async function load(silent=false){
  requestRef.current?.abort();
  const request=new AbortController();requestRef.current=request;
  if(!silent){setLoading(true);setData(null)}setError('');fitNext.current=!silent;
  try{
   const query=new URLSearchParams({...filters.current.range,team:filters.current.team});
   const response=await fetch('/api/map/services?'+query,{signal:request.signal});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao consultar o mapa.');
   if(!request.signal.aborted)setData(previous=>silent&&JSON.stringify(previous)===JSON.stringify(result)?previous:result);
  }catch(error){if(!request.signal.aborted)setError(error instanceof Error?error.message:'Falha ao consultar o mapa.')}
  finally{if(!request.signal.aborted)setLoading(false)}
 }
 const routeRequest=useRef<AbortController|null>(null);
 useEffect(()=>{routeRequest.current?.abort();setRoute(null);setRouteBusy(false);setRouteMessage('');setMode(previous=>previous==='route'?'points':previous);void load();const timer=window.setInterval(()=>void load(true),60000);return ()=>{window.clearInterval(timer);requestRef.current?.abort();routeRequest.current?.abort()}},[range.start,range.end,team]);
 async function suggestRoute(){
  if(!team||!range.start||routeBusy)return;
  routeRequest.current?.abort();const request=new AbortController();routeRequest.current=request;
  setRouteBusy(true);setRouteMessage('');
  try{
   const response=await fetch('/api/calendar/route-preview?'+new URLSearchParams({team,date:range.start}),{signal:request.signal});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível calcular a sequência.');
   if(!request.signal.aborted){setRoute(result);setMode('route');setSigaFilter('');setOnlyPhotos(false);setSearch('');}
  }catch(error){if(!request.signal.aborted)setRouteMessage(error instanceof Error?error.message:'Falha ao calcular a sequência.')}
  finally{if(!request.signal.aborted)setRouteBusy(false)}
 }
 async function saveRoute(){
  if(!route||!team||routeBusy||!canPlan||!window.confirm('Salvar a sequência sugerida para '+team+' em '+br(range.start)+'?'))return;
  setRouteBusy(true);setRouteMessage('');
  try{
   const response=await fetch('/api/calendar/reorder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({team_code:team,scheduled_date:range.start,ids:route.ids,revisions:route.revisions})});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Falha ao salvar a rota.');
   setRoute(null);setMode('points');setRouteMessage('Sequência da rota salva.');await load();
  }catch(error){setRouteMessage(error instanceof Error?error.message:'Falha ao salvar a sequência.')}
  finally{setRouteBusy(false)}
 }

 useEffect(()=>{
  if(!map.current||!layer.current)return;
  layer.current.clearLayers();
  if(!data){tags.current?.set([]);return}
  const visible=data.points.filter(matches);
  const byId=new Map(visible.map(point=>[point.id,point]));
  const ordered=route?.ids.map(id=>byId.get(id)).filter((point):point is Point=>!!point)||[];
  if(mode==='heat'){
   // Agrupamento por células de tela para revelar concentrações na escala atual.
   const groups=new Map<string,{lat:number;lng:number;count:number}>();
   for(const point of visible){
    const pixel=map.current.project([point.lat,point.lng],mapZoom);
    const key=Math.floor(pixel.x/64)+'|'+Math.floor(pixel.y/64);
    const group=groups.get(key)||{lat:0,lng:0,count:0};group.lat+=point.lat;group.lng+=point.lng;group.count++;groups.set(key,group);
   }
   for(const group of groups.values()){
    const center:L.LatLngExpression=[group.lat/group.count,group.lng/group.count];
    const color=group.count>=6?'#dc2626':group.count>=3?'#f59e0b':'#16a34a';
    const radius=Math.min(32,12+Math.sqrt(group.count)*4);
    L.circleMarker(center,{radius:radius*1.45,stroke:false,fillColor:color,fillOpacity:.13,interactive:false}).addTo(layer.current);
    L.circleMarker(center,{radius,weight:1,color,fillColor:color,fillOpacity:.52}).bindTooltip(group.count+' serviço(s) nesta região').addTo(layer.current);
   }
  }else{
   // Pendências por baixo e maiores: no mesmo poste de um serviço do dia, sobra o anel em volta dele.
   const places=new Map<string,Near[]>();
   for(const item of near?.items||[]){const key=item.lat+','+item.lng;places.set(key,[...(places.get(key)||[]),item])}
   for(const list of places.values()){
    const on=list.some(item=>picked.has(item.order));
    L.circleMarker([list[0].lat,list[0].lng],{radius:list[0].meters?7:12,weight:3,color:'#111827',fillColor:on?'#111827':'#fff',fillOpacity:1})
     .bindTooltip(`<b>${escape(geoText(list[0].geo))}</b> · sem data<br>${list.slice(0,6).map(item=>`${escape(item.order)} · ${escape(item.description||'Sem descrição')}`).join('<br>')}${list.length>6?`<br>e mais ${list.length-6}`:''}${kmlNote(list[0].geo)}`)
     .on('click',()=>pick(list.map(item=>item.order))).addTo(layer.current);
   }
   if(mode==='route'&&ordered.length>1)L.polyline(ordered.map(point=>[point.lat,point.lng] as [number,number]),{color:'#25599b',weight:4,opacity:.85,dashArray:'7 5'}).addTo(layer.current);
  // Ordens no mesmo poste têm o mesmo GPS: o ponto de cima responde por todas.
  const spots=new Map<string,Point[]>();
  for(const point of visible){const key=point.lat+','+point.lng;spots.set(key,[...(spots.get(key)||[]),point])}
  const details=(point:Point)=>{
   const html=`<b>${escape(point.order)}</b> · ${escape(geoText(point.geo))}<br>Equipe: <b>${escape(point.team)}</b><br>Programado para: <b>${br(point.date)}</b>`+
    (point.siga_status?`<br>SIGA: <b>${escape(point.siga_status)}</b>${point.siga_start?' · '+escape(point.siga_start)+(point.siga_end?'–'+escape(point.siga_end):''):''}`:'<br>SIGA: sem atividade sincronizada')+(point.status?`<br>Retorno no sistema: ${escape(point.status)}`:'')+(point.description?`<br><small>${escape(point.description)}${point.al?' · '+escape(point.al):''}</small>`:'');
   const activityNote=(point.siga_activity_count||0)>1?'<br><small>'+point.siga_activity_count+' atividades SIGA · status mais recente</small>':'';
   const photoCount=point.photos?.length?`<br>📷 ${point.photos.length} foto(s) do SIGA — clique para ver`:'';
   const gallery=point.photos?.length?'<div class="map-photos">'+point.photos.map(photo=>`<a href="/api/siga/photos/${encodeURIComponent(photo.id)}" data-title="Ordem ${escape(point.order)} · ${escape(point.team)}" target="_blank" rel="noopener"><img src="/api/siga/photos/${encodeURIComponent(photo.id)}?mini=1" alt="Foto ${escape(photo.form)}" loading="lazy"><small>${escape(photo.form)}</small></a>`).join('')+'</div>':'';
   return {tip:html+activityNote+photoCount,popup:html+activityNote+gallery};
  };
  for(const point of visible){
   const together=spots.get(point.lat+','+point.lng)!,place=`<br>GPS ${gps(point.lat,point.lng)}${kmlNote(point.geo)}`,others=together.length-1;
   const position=mode==='route'&&route?route.ids.indexOf(point.id)+1:0;
   const marker=position?L.marker([point.lat,point.lng],{icon:L.divIcon({className:'map-route-number',html:String(position),iconSize:[26,26],iconAnchor:[13,13]})}):L.circleMarker([point.lat,point.lng],{radius:point.siga_status?8:7,weight:point.siga_status?4:2,color:sigaRing(point.siga_status),fillColor:colors[point.team]||'#475569',fillOpacity:.9});
   marker.bindTooltip(()=>details(point).tip+place+(others?`<br><b>Mais ${others} ${others===1?'ordem':'ordens'} neste ponto.</b> Clique para ver.`:''))
    .bindPopup(()=>[point,...together.filter(other=>other!==point)].map(other=>details(other).popup).join('<hr>')+place,{maxWidth:360,maxHeight:380}).addTo(layer.current);
   if(search.trim()&&visible.length===1)window.setTimeout(()=>marker.openPopup(),300);
  }}
  tags.current?.set(mode==='heat'?[]:[...visible.map(point=>({lat:point.lat,lng:point.lng,color:colors[point.team]||'#475569',lines:[geoText(point.geo)]})),...(near?.items||[]).map(item=>({lat:item.lat,lng:item.lng,color:'#111827',lines:[geoText(item.geo)]}))]);
  if(fitNext.current&&visible.length){fitNext.current=false;map.current.fitBounds(L.latLngBounds(visible.map(point=>[point.lat,point.lng] as [number,number])),{padding:[30,30],maxZoom:search.trim()?18:14});}
 },[data,sigaFilter,onlyPhotos,search,mode,route,mapZoom,near,picked,teams.join()]);
 // Sem coordenada não há ponto: seguem a pesquisa, mas não os filtros do SIGA.
 useEffect(()=>{lost.current?.set((data?.no_gps||[]).filter(item=>item.order.includes(search.trim())).map(item=>({order:item.order,geo:item.geo,detail:[item.team,item.description,item.al&&'AL '+item.al].filter(Boolean).join(' · ')})))},[data,search]);
 const upcoming=range.start>=dateKey(new Date()),nearReady=nearOn&&!!team&&upcoming&&mode!=='heat';
 // A lista muda quando a programação da equipe muda, não a cada atualização do SIGA.
 const stops=data?data.points.map(point=>point.id).join(','):null;
 useEffect(()=>{
  setNearError('');if(!nearReady||stops===null){setNear(null);return}
  const controller=new AbortController();setNearBusy(true);
  void(async()=>{
   try{
    const response=await fetch('/api/map/nearby?'+new URLSearchParams({team,date:range.start,radius}),{signal:controller.signal}),result=await response.json();
    if(!response.ok)throw Error(result.error||'Não foi possível procurar as pendências.');
    if(!controller.signal.aborted){setNear(result);setPicked(previous=>new Set((result as NearData).items.map(item=>item.order).filter(order=>previous.has(order))))}
   }catch(failure){if(!controller.signal.aborted){setNear(null);setNearError(failure instanceof Error?failure.message:'Não foi possível procurar as pendências.')}}
   finally{if(!controller.signal.aborted)setNearBusy(false)}
  })();
  return ()=>controller.abort();
 },[nearReady,team,range.start,radius,stops]);
 function pick(orders:string[]){setPicked(previous=>{const next=new Set(previous),all=orders.every(order=>next.has(order));orders.forEach(order=>all?next.delete(order):next.add(order));return next})}
 async function programNear(){
  const items=near?.items.filter(item=>picked.has(item.order))||[];
  if(!submit||!near||!items.length||!window.confirm(`Programar ${items.length} ${items.length===1?'ordem':'ordens'} para ${near.team} em ${br(near.date)}?`))return;
  setNearBusy(true);setNearError('');
  try{
   const saved=await submit('/api/program-services/bulk','POST',{team_code:near.team,scheduled_date:near.date,items:items.map(item=>({execution_order:item.order}))});
   if(!saved)return;
   setPicked(new Set());setRouteMessage(`${saved.created} ${saved.created===1?'ordem programada':'ordens programadas'} para ${near.team} em ${br(near.date)}, no fim da sequência do dia.`);
   onChanged?.();await load(true);
  }catch(failure){setNearError(failure instanceof Error?failure.message:'Não foi possível programar.')}finally{setNearBusy(false)}
 }
 const shownTeams=[...new Set(data?.points.map(point=>point.team)||[])].sort();
 const photoTotal=data?.points.filter(point=>point.photos?.length).length||0,divergentTotal=data?.points.filter(divergent).length||0;
 const siga=data?.siga_synced_at?new Date(data.siga_synced_at):null,sigaOld=!!siga&&siga.toDateString()!==new Date().toDateString();
 const sigaTime=siga?.toLocaleString('pt-BR',sigaOld?{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}:{hour:'2-digit',minute:'2-digit'});
 return <div className="intelligence-page">
  <section className="panel">
   <Fold title={`Filtros · ${br(range.start)}${team?' · '+team:''}`}>
   <div className="intelligence-controls map-filters">
    <label>Data<input type="date" value={range.start} onChange={event=>setRange({start:event.target.value,end:event.target.value})}/></label>
    <label>Pesquisar ordem<input type="search" inputMode="numeric" placeholder={mobile?'Ex.: 6001310442':'Pesquisar ordem'} value={search} onChange={event=>{fitNext.current=true;setMode(previous=>previous==='route'?'points':previous);setSearch(event.target.value.replace(/\D/g,''))}}/></label>
    <label>Equipe<select value={team} onChange={event=>setTeam(event.target.value)}><option value="">Todas</option>{teams.map(code=><option key={code} value={code}>{code}</option>)}</select></label>
    <label>Status no SIGA<select value={sigaFilter} onChange={event=>{fitNext.current=true;setMode(previous=>previous==='route'?'points':previous);setSigaFilter(event.target.value)}}><option value="">Todos</option><option value="concluido">Somente concluídas</option><option value="divergente">Concluídas sem retorno Executado</option><option value="sem-foto">Concluídas sem foto</option><option value="andamento">Iniciadas ou em deslocamento</option><option value="pendente">Pendentes</option><option value="problema">Canceladas ou não concluídas</option><option value="sem">Sem dado do SIGA</option></select></label>
    <div className="map-checks">
      <label className="map-check"><input type="checkbox" checked={onlyPhotos} onChange={event=>{fitNext.current=true;setMode(previous=>previous==='route'?'points':previous);setOnlyPhotos(event.target.checked)}}/> Somente com fotos</label>
      <label className="map-check" title={!team?'Escolha uma equipe':!upcoming?'Escolha hoje ou uma data futura':undefined}><input type="checkbox" checked={nearOn&&!!team&&upcoming} disabled={!team||!upcoming} onChange={event=>setNearOn(event.target.checked)}/> Pendências perto da equipe</label>
    </div>
    {nearReady&&<label>Até<select value={radius} onChange={event=>setRadius(event.target.value)}><option value="0.5">500 m</option><option value="1">1 km</option><option value="2">2 km</option><option value="5">5 km</option></select></label>}
    <button className="primary" disabled={loading||!range.start} onClick={()=>void load()}><RefreshCw size={15}/> {loading?'Carregando…':'Atualizar'}</button>
   </div>
   </Fold>
   {error&&<p role="alert" className="warning">{error}</p>}
   {tileError&&<p role="status" className="map-tile-notice">Alguns trechos do mapa de ruas não carregaram.</p>}
   {data&&search.trim()&&!data.points.some(matches)&&!data.no_gps.some(item=>item.order.includes(search.trim()))&&<p role="status" className="warning">Nenhuma ordem com "{search.trim()}" programada em {br(range.start)}{sigaFilter||onlyPhotos?' com os filtros escolhidos':''}. Confira a data.</p>}
   <div className="map-summary">
    {data&&<><b>{sigaFilter||onlyPhotos||search.trim()?data.points.filter(matches).length+' de ':''}{data.points.length} {data.points.length===1?'serviço':'serviços'} no mapa</b>{data.missing?<span>{data.missing} SEM GPS</span>:null}{photoTotal>0&&<span>{photoTotal} com fotos do SIGA</span>}{divergentTotal>0&&<span>{divergentTotal} {divergentTotal===1?'divergência':'divergências'} de retorno</span>}
    <span className={sigaOld?'map-siga-old':undefined}>{!data.siga_synced_at?'O SIGA ainda não enviou dados':sigaOld?'SIGA sem atualizar desde '+sigaTime:'SIGA atualizado hoje às '+sigaTime}</span><a className="map-siga-link" href="https://equatorialenergia.fs.ocs.oraclecloud.com/" target="_blank" rel="noopener noreferrer">Abrir SIGA <ExternalLink size={13} aria-hidden="true"/></a></>}
    <details className="map-legends"><summary>Legenda</summary>
     <div className="map-legend"><b>Status no SIGA</b><span><i style={{background:'#fff',border:'3px solid #16a34a'}}/>Concluído</span><span><i style={{background:'#fff',border:'3px solid #f59e0b'}}/>Iniciado ou em deslocamento</span><span><i style={{background:'#fff',border:'3px solid #dc2626'}}/>Cancelado ou não concluído</span><span><i style={{background:'#fff',border:'1px solid #94a3b8'}}/>Pendente ou sem dado</span></div>
     {shownTeams.length>0&&<div className="map-legend"><b>Equipes</b>{shownTeams.map(code=><span key={code}><i style={{background:colors[code]||'#475569'}}/>{code}</span>)}</div>}
    </details>
    <div className="calendar-view-switch map-style-switch" aria-label="Camadas de serviços"><button type="button" aria-pressed={mode==='points'} onClick={()=>setMode('points')}><MapIcon size={15}/> Pontos</button><button type="button" aria-pressed={mode==='heat'} onClick={()=>setMode('heat')}><Activity size={15}/> Mapa de calor</button><button type="button" aria-pressed={mode==='route'} disabled={!team||routeBusy} onClick={()=>void suggestRoute()}><Route size={15}/> {routeBusy?'Calculando…':'Sugerir rota'}</button></div>
   </div>
   {routeMessage&&<p role="status" className="notice">{routeMessage}</p>}
   {nearError&&<p role="alert" className="warning">{nearError}</p>}
   {nearReady&&!near&&nearBusy&&<p role="status" className="muted">Procurando pendências perto da equipe…</p>}
   {nearReady&&near&&<div className="map-near" aria-busy={nearBusy}>
    <p><b>{!near.stops?'A equipe não tem serviço com GPS neste dia.':near.total?`${near.total} ${near.total===1?'ordem sem data':'ordens sem data'} perto dos serviços de ${near.team}.`:`Nenhuma ordem sem data perto dos serviços de ${near.team}. Aumente a distância.`}</b>{near.total>near.items.length&&` Mostrando as ${near.items.length} mais próximas.`}{near.total>0&&' Distância em linha reta. No mapa, elas são os círculos de borda preta.'}</p>
    {near.items.length>0&&<ul>{near.items.map(item=><li key={item.order}><label>{canPlan&&submit&&<input type="checkbox" checked={picked.has(item.order)} onChange={()=>pick([item.order])}/>}<span><b>{item.order}</b> · {geoText(item.geo)} · {item.meters?item.meters<1000?`a ${item.meters} m`:`a ${(item.meters/1000).toLocaleString('pt-BR',{maximumFractionDigits:1})} km`:'no mesmo poste'}{item.priority&&` · ${item.priority}`}<small>{item.description||'Sem descrição'}{item.al&&` · AL ${item.al}`}{item.kind>0&&` · voltou em ${br(item.last_date)}${item.reason?`: ${item.reason}`:''}`}</small></span></label></li>)}</ul>}
    {canPlan&&submit&&near.items.length>0&&<div className="map-near-actions"><button type="button" className="primary" disabled={nearBusy||!picked.size} onClick={()=>void programNear()}><Save size={14}/> Programar {picked.size||''}</button>{picked.size>0&&<button type="button" onClick={()=>setPicked(new Set())}>Limpar</button>}</div>}
   </div>}
   {mode==='heat'&&<div className="map-legend"><b>Serviços por região</b><span><i style={{background:'#16a34a'}}/>1–2</span><span><i style={{background:'#f59e0b'}}/>3–5</span><span><i style={{background:'#dc2626'}}/>6 ou mais</span><span>A escala acompanha o zoom.</span></div>}
   {mode==='route'&&route&&<div className="map-route-summary"><b>Sequência sugerida</b><span>{route.located} com localização · {route.missing} sem coordenadas</span><span>{route.before_km} km → {route.after_km} km (linha reta)</span>{canPlan&&<button type="button" className="primary" disabled={routeBusy||route.located<2} onClick={()=>void saveRoute()}><Save size={14}/> Salvar sequência</button>}</div>}
  </section>
  <section className="panel map-panel" data-map-mode={mode}><div ref={element} className="services-map" role="region" aria-label="Mapa de serviços"/><NetworkLayer map={board}/></section>
  {viewer&&<div className="photo-viewer" role="dialog" aria-modal="true" aria-label="Foto do SIGA" onClick={()=>setViewer(null)}>
   <div className="photo-viewer-box" onClick={event=>event.stopPropagation()}>
    <div className="photo-viewer-head"><b>{viewer.title}</b><span>Foto {viewer.index+1} de {viewer.photos.length}</span><button type="button" onClick={()=>setViewer(null)} aria-label="Fechar">✕</button></div>
    <img src={viewer.photos[viewer.index]} alt={`Foto ${viewer.index+1} do SIGA`}/>
    {viewer.photos.length>1&&<div className="photo-viewer-nav"><button type="button" onClick={()=>setViewer(previous=>previous&&{...previous,index:(previous.index+previous.photos.length-1)%previous.photos.length})}>‹ Anterior</button><a href={viewer.photos[viewer.index]} target="_blank" rel="noopener">Abrir em tamanho original</a><button type="button" onClick={()=>setViewer(previous=>previous&&{...previous,index:(previous.index+1)%previous.photos.length})}>Próxima ›</button></div>}
   </div>
  </div>}
 </div>;
}
