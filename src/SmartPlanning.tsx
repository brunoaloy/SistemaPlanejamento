import {useEffect,useMemo,useRef,useState} from 'react';
import L from 'leaflet';
import NetworkLayer from './NetworkLayer';
import {geoText,gps,kmlNote,noGpsBox,orderTags,type OrderSpot} from './orderTags';
import 'leaflet/dist/leaflet.css';
import {CloudRain,Crosshair,ExternalLink,RefreshCw,Sparkles,X} from 'lucide-react';
import {br,iso,todayISO} from './calendarDates';
import './intelligence.css';

type Item={order:string;type:string;lat:number;lng:number;recovered:boolean;area:string;geo:string;al:string;priority:string;package:string;description:string;kind:number;base_km:number;base_min?:number;road?:boolean;far?:boolean;reason:string;last_date:string;cents?:number|null};
type Group={team:string;load:number;limit:number;off:string;away?:{type:string;start:string;end:string;note:string;back:string}|null;planned:[string,number,number,string][];items:Item[];km:number;poles:number;left:number;planned_cents?:number;suggested_cents?:number;goal_cents?:number|null};
type Named={name:string;total:number};
type Result={date:string;counts:Record<'total'|'ready'|'no_gps'|'suspect'|'blocked'|'handoff'|'no_team',number>;areas:Named[];packages:Named[];base:Point;defects:(Named&{key:string})[];reasons:Named[];suspects:{order:string;al:string;km:number}[];no_gps:{order:string;geo:string;al:string;area:string;description:string}[];pace:Record<string,number>;weather:{kind:string;when:string[]}|null;groups:Group[]};
export type Submit=(url:string,method:string,payload:Record<string,unknown>)=>Promise<{created:number}|null>;
type Point=[number,number];
type Route={available:boolean;km:number;minutes:number;far:number;line:Point[]};

const palette=['#2563eb','#c2410c','#15803d','#9333ea','#b91c1c','#0e7490','#be185d','#4d7c0f','#6d28d9','#a16207','#0f766e','#334155','#4f46e5'];
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const reais=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const money=(cents:number)=>reais.format(cents/100);
const orders=(total:number)=>`${number.format(total)} ${total===1?'ordem':'ordens'}`;
const title=(name:string)=>name.toLocaleLowerCase('pt-BR').replace(/(^|\s)\S/g,letter=>letter.toLocaleUpperCase('pt-BR')).replace(/\sD(a|e|o)\s/g,' d$1 ');
const plan=(name:string)=>title(name.replaceAll('_',' '));
const short=(team:string)=>team.replace('RS-OSO-','');
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
const MORE=5;
const PERIODS:Record<string,string>={manha:'de manhã',tarde:'à tarde',noite:'à noite'};
const message=(error:unknown)=>error instanceof Error?error.message:'Não foi possível concluir.';
function nextWorkday(){const day=new Date();do day.setDate(day.getDate()+1);while([0,6].includes(day.getDay()));return iso(day)}
// Distância em linha reta, para refazer a conta quando uma ordem é desmarcada.
function distance(points:Point[]){let total=0;for(let i=1;i<points.length;i++)total+=Math.hypot((points[i][0]-points[i-1][0])*111.2,(points[i][1]-points[i-1][1])*96.5);return total}
// Percurso do dia: sai da base, passa pelos já programados e pela sugestão, e volta.
const dayRoute=(base:Point,group:Group,items:Item[])=>[base,...group.planned.map(([,lat,lng])=>[lat,lng] as Point),...items.map(item=>[item.lat,item.lng] as Point),base];
// O Google aceita até 9 paradas: em rotas maiores vão postes espalhados por igual, sempre com o primeiro e o último.
function googleRoute(route:Point[]){
 const text=route.map(point=>point.join(',')),stops=text.slice(1,-1).filter((stop,index,list)=>stop!==list[index-1]);
 const kept=stops.length<=9?stops:Array.from({length:9},(_,index)=>stops[Math.round(index*(stops.length-1)/8)]);
 return 'https://www.google.com/maps/dir/?'+new URLSearchParams({api:'1',travelmode:'driving',origin:text[0],destination:text[0],waypoints:kept.join('|')});
}
const drive=(minutes:number)=>minutes<60?`${minutes} min`:`${Math.floor(minutes/60)} h${minutes%60?` ${minutes%60} min`:''}`;
const routeKey=(points:Point[])=>points.filter((point,index)=>!index||String(point)!==String(points[index-1])).map(point=>point.join(',')).join(';');
function DefectFilter({options,value,onChange}:{options:(Named&{key:string})[];value:string[];onChange:(value:string[])=>void}){
 const [open,setOpen]=useState(false),[text,setText]=useState(''),box=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!open)return;const away=(event:MouseEvent)=>{if(!box.current?.contains(event.target as Node))setOpen(false)},key=(event:KeyboardEvent)=>{if(event.key==='Escape')setOpen(false)};document.addEventListener('mousedown',away);document.addEventListener('keydown',key);return ()=>{document.removeEventListener('mousedown',away);document.removeEventListener('keydown',key)}},[open]);
 const plain=(word:string)=>word.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),words=plain(text).split(' ').filter(Boolean);
 const shown=options.filter(item=>words.every(word=>plain(item.name).includes(word))),missing=shown.filter(item=>!value.includes(item.key));
 return <div className="plan-defect" ref={box}><span>Defeito</span>
  <button type="button" aria-expanded={open} onClick={()=>{setOpen(!open);setText('')}}>{value.length===1?options.find(item=>item.key===value[0])?.name||'1 defeito':value.length?`${value.length} defeitos`:'Todos'}</button>
  {open&&<div className="plan-defect-menu"><input autoFocus value={text} onChange={event=>setText(event.target.value)} placeholder="Buscar, ex.: poste" aria-label="Buscar defeito"/>
   <div className="plan-defect-tools"><button type="button" disabled={!missing.length||!text.trim()} onClick={()=>onChange([...value,...missing.map(item=>item.key)])}>Marcar os da busca{text.trim()&&` (${shown.length})`}</button><button type="button" disabled={!value.length} onClick={()=>onChange([])}>Limpar</button></div>
   <div className="plan-defect-list">{shown.map(item=><label key={item.key}><input type="checkbox" checked={value.includes(item.key)} onChange={()=>onChange(value.includes(item.key)?value.filter(key=>key!==item.key):[...value,item.key])}/><span>{item.name}</span><small>{number.format(item.total)}</small></label>)}{!shown.length&&<p className="muted">Nenhum defeito com esse nome.</p>}</div></div>}
 </div>;
}
async function load(query:URLSearchParams,signal?:AbortSignal):Promise<Result>{
 const response=await fetch('/api/planning/suggestions?'+query,{signal}),data=await response.json();
 if(!response.ok)throw Error(data.error||'Falha ao calcular a sugestão.');
 return data;
}

export default function SmartPlanning({teams,submit,onAdjust,onChanged}:{teams:string[];submit:Submit;onAdjust:(orders:string[],team:string,date:string)=>void;onChanged:()=>void}){
 const [date,setDate]=useState(nextWorkday),[picked,setPicked]=useState<string[]>(()=>teams.length<=6?teams:[]);
 const [limit,setLimit]=useState(''),[area,setArea]=useState(''),[pack,setPack]=useState(''),[defects,setDefects]=useState<string[]>([]),[blocked,setBlocked]=useState(false);
 const [start,setStart]=useState<Point|null>(null),[placing,setPlacing]=useState(false);
 const [options,setOptions]=useState<Result|null>(null),[result,setResult]=useState<Result|null>(null);
 const [off,setOff]=useState<Set<string>>(new Set()),[done,setDone]=useState<string[]>([]),[open,setOpen]=useState(''),[avoid,setAvoid]=useState<Record<string,Point[]>>({});
 const [routes,setRoutes]=useState<Record<string,Route>>({}),[busy,setBusy]=useState(''),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [board,setBoard]=useState<L.Map|null>(null);
 const element=useRef<HTMLDivElement>(null),map=useRef<L.Map|null>(null),layer=useRef<L.LayerGroup|null>(null),tags=useRef<ReturnType<typeof orderTags>|null>(null),lost=useRef<ReturnType<typeof noGpsBox>|null>(null),place=useRef<(point:Point)=>void>(()=>{});
 const color=(team:string)=>palette[Math.max(0,teams.indexOf(team))%palette.length];

 useEffect(()=>{const controller=new AbortController();load(new URLSearchParams({date:todayISO()}),controller.signal).then(setOptions).catch(failure=>{if(!controller.signal.aborted)setError(message(failure))});return ()=>controller.abort()},[]);
 useEffect(()=>{
  if(!element.current)return;
  const instance=L.map(element.current).setView([-29.8,-50.2],9);map.current=instance;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,referrerPolicy:'strict-origin-when-cross-origin',attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(instance);
  layer.current=L.layerGroup().addTo(instance);tags.current=orderTags(instance);lost.current=noGpsBox(instance);setBoard(instance);
  instance.on('click',event=>place.current([event.latlng.lat,event.latlng.lng]));
  return ()=>{instance.remove();map.current=null};
 },[]);
 place.current=point=>{if(placing){setStart(point);setPlacing(false);clear()}};

 function clear(){setResult(null);setAvoid({});setOff(new Set());setDone([]);setOpen('');setNotice('');setError('')}
 const query=(list:string[],extra:Record<string,string>={},away:Point[]=[])=>{
  const params=new URLSearchParams({date,area,package:pack,...(limit?{limit}:{}),...(blocked?{blocked:'1'}:{}),...(start?{start:start.map(value=>value.toFixed(6)).join(',')}:{}),...extra});
  list.forEach(team=>params.append('team',team));defects.forEach(key=>params.append('defect',key));away.forEach(point=>params.append('avoid',point.join(',')));return params;
 };
 async function suggest(day=date){
  clear();if(day!==date)setDate(day);setPlacing(false);setBusy('all');
  try{const data=await load(query(picked,{date:day}));setResult(data);setOptions(data);setOpen(data.groups.find(group=>group.items.length)?.team||'')}
  catch(failure){setError(message(failure))}finally{setBusy('')}
 }
 // Troca só esta equipe de região, sem mexer nas ordens das outras.
 async function another(group:Group){
  if(!result||!group.items.length)return;
  const away=[...(avoid[group.team]||[]),[group.items[0].lat,group.items[0].lng] as Point],taken=result.groups.filter(item=>item!==group).flatMap(item=>item.items.map(row=>row.order)).join(',');
  setBusy(group.team);setError('');
  try{
   const next=(await load(query([group.team],{taken},away))).groups[0];
   if(!next.items.length){setAvoid(previous=>({...previous,[group.team]:[]}));setNotice(`Não há outra região para ${short(group.team)} com estes filtros.`);return}
   setAvoid(previous=>({...previous,[group.team]:away}));setResult(previous=>previous&&{...previous,groups:previous.groups.map(item=>item.team===group.team?next:item)});setOpen(group.team);
  }catch(failure){setError(message(failure))}finally{setBusy('')}
 }
 // Dia completo pelo ritmo da equipe: pede mais algumas só para ela, sem mexer nas outras.
 async function more(group:Group){
  if(!result)return;
  setBusy(group.team);setError('');setNotice('');
  try{
   const taken=result.groups.filter(item=>item!==group).flatMap(item=>item.items.map(row=>row.order)).join(','),next=(await load(query([group.team],{taken,limit:String(Math.min(100,group.load+MORE))}))).groups[0];
   if(!next.items.length){setNotice(`Não há mais ordens para ${short(group.team)} com estes filtros.`);return}
   setResult(previous=>previous&&{...previous,groups:previous.groups.map(item=>item.team===group.team?next:item)});setOpen(group.team);
  }catch(failure){setError(message(failure))}finally{setBusy('')}
 }
 const chosen=(group:Group)=>group.items.filter(item=>!off.has(item.order));
 async function program(group:Group){
  const items=chosen(group);
  if(!result||!items.length||!window.confirm(`Programar ${orders(items.length)} para ${group.team} em ${br(result.date)}, nesta sequência?`))return;
  setBusy(group.team);setError('');
  try{
   const saved=await submit('/api/program-services/bulk','POST',{team_code:group.team,scheduled_date:result.date,items:items.map(item=>({execution_order:item.order}))});
   if(!saved)return;
   setDone(previous=>[...previous,group.team]);
   setNotice(`${orders(saved.created)} ${saved.created===1?'programada':'programadas'} para ${group.team} em ${br(result.date)}.`);
   setResult(previous=>previous&&{...previous,groups:previous.groups.map(item=>item.team===group.team?{...item,load:item.load+items.length,planned:[...item.planned,...items.map(row=>[row.order,row.lat,row.lng,row.geo] as [string,number,number,string])],planned_cents:item.planned_cents===undefined?undefined:item.planned_cents+selectedCents(item),items:[],km:0,poles:0,left:0}:item)});
   onChanged();
  }catch(failure){setError(message(failure))}finally{setBusy('')}
 }
 const roads=(result?.groups||[]).filter(group=>chosen(group).length).map(group=>routeKey(dayRoute(result!.base,group,chosen(group))));
 // Pede o caminho pelas ruas de cada percurso novo na tela, com uma pausa curta para quem desmarca várias seguidas.
 useEffect(()=>{
  const wanted=roads.filter(key=>!routes[key]);if(!wanted.length)return;
  const controller=new AbortController(),timer=window.setTimeout(()=>void Promise.all(wanted.map(async key=>{
   try{const response=await fetch('/api/planning/route?points='+encodeURIComponent(key),{signal:controller.signal});return [key,response.ok?await response.json():{available:false}] as const}
   catch{return [key,{available:false}] as const}
  })).then(found=>{if(!controller.signal.aborted)setRoutes(previous=>({...previous,...Object.fromEntries(found)}))}),250);
  return ()=>{window.clearTimeout(timer);controller.abort()};
 },[roads.join('|')]);
 // Quem não vê o preço de cada ordem recebe só o total da sugestão, repartido pela quantidade marcada.
 const selectedCents=(group:Group)=>group.items.some(item=>item.cents!==undefined)?chosen(group).reduce((total,item)=>total+(item.cents||0),0):Math.round((group.suggested_cents||0)*chosen(group).length/Math.max(1,group.items.length));

 useEffect(()=>{
  const target=layer.current;if(!target)return;target.clearLayers();
  const base=options?.base,labels:OrderSpot[]=[];
  if(base)L.marker(base,{icon:L.divIcon({className:'plan-base',html:'<span>Base</span>',iconSize:[46,24],iconAnchor:[23,12]}),title:'Base: saída das equipes',zIndexOffset:500}).addTo(target);
  if(start)L.marker(start,{icon:L.divIcon({className:'plan-start',html:'<span></span>',iconSize:[22,22],iconAnchor:[11,11]}),title:'Ponto de partida'}).addTo(target);
  for(const group of result?.groups||[]){
   if(open&&open!==group.team)continue;
   for(const [order,lat,lng,geo] of group.planned)L.circleMarker([lat,lng],{radius:6,weight:2,color:color(group.team),fillColor:'#fff',fillOpacity:1}).bindTooltip(`<b>${escape(geoText(geo))}</b><br>${escape(order)} · já programada para ${escape(short(group.team))}<br>GPS ${gps(lat,lng)}${kmlNote(geo)}`).addTo(target);
   labels.push(...group.planned.map(([,lat,lng,geo])=>({lat,lng,color:color(group.team),lines:[geoText(geo)]})));
   const items=chosen(group),spots=new Map<string,number[]>();
   items.forEach((item,index)=>{const key=item.lat+','+item.lng;spots.set(key,[...(spots.get(key)||[]),index])});
   if(base&&spots.size){
    const points=dayRoute(base,group,items),road=routes[routeKey(points)];
    // Com todas as equipes na tela, os caminhos se cobrem: o traçado inteiro só aparece ao abrir uma.
    if(road?.available)L.polyline(road.line,{color:color(group.team),weight:open?5:3,opacity:open?.75:.45}).addTo(target);
    else L.polyline(points,{color:color(group.team),weight:3,opacity:.55,dashArray:'6 6'}).addTo(target);
   }
   for(const list of spots.values()){
    const item=items[list[0]],geos=[...new Set(list.map(index=>geoText(items[index].geo)))];
    labels.push({lat:item.lat,lng:item.lng,color:color(group.team),lines:geos});
    L.circleMarker([item.lat,item.lng],{radius:7,weight:2,color:'#fff',fillColor:color(group.team),fillOpacity:1})
     .bindTooltip(`<b>${escape(geos.join(' · '))}</b><br>${escape(short(group.team))} · AL ${escape(item.al||'—')} · ${number.format(item.base_km)} km da base${item.road?'':' em linha reta'}<br>${list.slice(0,6).map(index=>`${index+1}. ${escape(items[index].order)} · ${escape(items[index].description||'Sem descrição')}`).join('<br>')}${list.length>6?`<br>e mais ${list.length-6}`:''}<br>GPS ${gps(item.lat,item.lng)}${kmlNote(item.geo)}`).on('click',()=>setOpen(group.team)).addTo(target);
   }
  }
  tags.current?.set(labels);
 },[result,options,off,open,start,routes]);
 useEffect(()=>{
  const groups=(result?.groups||[]).filter(group=>!open||group.team===open),suggested=groups.flatMap(group=>group.items.map(item=>[item.lat,item.lng] as Point));
  // Os já programados podem estar longe: só entram no enquadramento quando não há sugestão.
  const spots=suggested.length?suggested:groups.flatMap(group=>group.planned.map(([,lat,lng])=>[lat,lng] as Point));
  if(spots.length)map.current?.fitBounds(L.latLngBounds(spots),{padding:[44,44],maxZoom:17});
 },[result,open]);

 useEffect(()=>{lost.current?.set((result||options)?.no_gps.map(item=>({order:item.order,geo:item.geo,detail:[item.description,title(item.area),item.al&&'AL '+item.al].filter(Boolean).join(' · ')}))||[])},[result,options]);
 const pace=useMemo(()=>picked.map(team=>options?.pace[team]).filter((value):value is number=>!!value),[options,picked]);
 const straight=roads.some(key=>routes[key]&&!routes[key].available);
 const counts=result?.counts,rain=result?.weather&&['rain','storm'].includes(result.weather.kind);
 return <div className="intelligence-page plan-page">
  <section className="panel plan-form">
   <div className="intelligence-controls">
    <label>Data<input type="date" min={todayISO()} value={date} onChange={event=>{if(event.target.value){setDate(event.target.value);clear()}}}/></label>
    <DefectFilter options={options?.defects||[]} value={defects} onChange={value=>{setDefects(value);clear()}}/>
    <label>Ordens por equipe<input type="number" min={1} max={100} value={limit} placeholder={pace.length?`Ritmo: ${Math.min(...pace)===Math.max(...pace)?pace[0]:`${Math.min(...pace)} a ${Math.max(...pace)}`}`:'Ritmo da equipe'} onChange={event=>{setLimit(event.target.value);clear()}}/></label>
    <label>Região<select value={area} onChange={event=>{setArea(event.target.value);clear()}}><option value="">Todas</option>{options?.areas.map(item=><option key={item.name} value={item.name}>{title(item.name)} ({number.format(item.total)})</option>)}</select></label>
    <label>Plano<select value={pack} onChange={event=>{setPack(event.target.value);clear()}}><option value="">Todos</option>{options?.packages.map(item=><option key={item.name} value={item.name}>{plan(item.name)} ({number.format(item.total)})</option>)}</select></label>
   </div>
   <div className="plan-row">
   <div className="plan-teams" role="group" aria-label="Equipes">{teams.map(team=><button key={team} type="button" aria-pressed={picked.includes(team)} disabled={!!busy} onClick={()=>{setPicked(list=>list.includes(team)?list.filter(item=>item!==team):[...list,team]);clear()}}><i style={{background:color(team)}}/>{short(team)}</button>)}
    {teams.length>1&&<button type="button" className="plan-link" disabled={!!busy} onClick={()=>{setPicked(picked.length===teams.length?[]:teams);clear()}}>{picked.length===teams.length?'Limpar':'Todas'}</button>}</div>
   {!teams.length&&<p className="warning">Nenhuma equipe está vinculada à sua conta.</p>}
   <div className="plan-actions">
    <button type="button" className="primary" disabled={!!busy||!picked.length||Number(limit||1)<1||Number(limit||1)>100} onClick={()=>void suggest()}><Sparkles size={16}/> {busy==='all'?'Calculando…':'Sugerir programação'}</button>
    {start?<button type="button" onClick={()=>{setStart(null);clear()}}><X size={15}/> Tirar ponto de partida</button>:<button type="button" aria-pressed={placing} onClick={()=>setPlacing(value=>!value)}><Crosshair size={16}/> {placing?'Clique no mapa':'Escolher ponto de partida'}</button>}
    <label className="plan-check"><input type="checkbox" checked={blocked} onChange={event=>{setBlocked(event.target.checked);clear()}}/> Incluir as que voltaram com impedimento</label>
   </div>
   </div>
   {error&&<p role="alert" className="warning">{error}</p>}{notice&&<p role="status" className="notice">{notice}</p>}
   {straight&&<p role="status" className="notice">O trajeto pelas ruas está indisponível agora. As distâncias aparecem em linha reta.</p>}
   {rain&&<p className="plan-rain"><CloudRain size={17}/> Previsão de {result!.weather!.kind==='storm'?'chuva com trovoada':'chuva'} em Osório neste dia{result!.weather!.when.length?' '+result!.weather!.when.map(name=>PERIODS[name]||name).join(' e '):''}.</p>}
  </section>
  <div className="plan-layout">
   <div ref={element} className="services-map plan-map" data-placing={placing||undefined} role="region" aria-label="Mapa da sugestão"/><NetworkLayer map={board} area={area}/>
   <aside className="plan-list" aria-busy={busy==='all'}>
    {!result&&<p className="muted">{busy==='all'?'Procurando os serviços mais próximos entre si…':options?`${orders(options.counts.ready)} prontas para programar nas suas equipes. Escolha as equipes e peça a sugestão.`:'Lendo a base de dados…'}</p>}
    {result?.groups.map(group=>{const items=chosen(group),away=items.filter(item=>item.far).length,full=!group.off&&!group.items.length&&!done.includes(group.team)&&group.load>=group.limit,shown=open===group.team,path=dayRoute(result.base,group,items),road=routes[routeKey(path)],cents=(group.planned_cents||0)+selectedCents(group),places=[...new Set(items.map(item=>title(item.area)))];return <article key={group.team} className="plan-group" data-open={shown||undefined}>
     <button type="button" className="plan-head" aria-expanded={shown} onClick={()=>setOpen(shown?'':group.team)}><i style={{background:color(group.team)}}/><b>{short(group.team)}</b><span>{group.off?group.off==='Folga'?'De folga neste dia':`Indisponível: ${group.off}`:group.items.length?`${orders(items.length)} em ${new Set(items.map(item=>item.lat+','+item.lng)).size} ${new Set(items.map(item=>item.lat+','+item.lng)).size===1?'poste':'postes'}`:done.includes(group.team)?'Programada agora':group.load>=group.limit?`Dia completo: ${number.format(group.load)} de ${number.format(group.limit)}`:'Nenhuma ordem disponível'}</span></button>
     {group.away&&<p>{group.away.type} de {br(group.away.start)}{group.away.end!==group.away.start&&` a ${br(group.away.end)}`} no calendário{group.away.note&&` (${group.away.note})`}. Não há sugestão nesse período{group.load>0&&`, mas já existem ${orders(group.load)} no dia`}.</p>}
     {full&&<p>A equipe já tem {orders(group.load)} no dia, e o combinado é {number.format(group.limit)}{limit?', em “Ordens por equipe”':', pelo ritmo dela'}.</p>}
     {!group.away&&!full&&<p>{places.slice(0,3).join(', ')}{places.length>3&&` e mais ${places.length-3}`}{places.length>0&&' · '}{group.load?`${number.format(group.load)} já no dia`:'Dia livre'}{group.goal_cents&&group.planned_cents!==undefined?cents?` · ${money(cents)}, ${Math.round(cents/group.goal_cents*100)}% da meta`:items.length?' · serviços sem preço no catálogo':'':''}</p>}
     {(group.away?.back||full)&&<div className="plan-group-actions">{group.away?.back?<button type="button" disabled={!!busy} onClick={()=>void suggest(group.away!.back)}>Sugerir para {br(group.away.back)}</button>:<button type="button" disabled={!!busy||group.load>=100} onClick={()=>void more(group)}>{busy===group.team?'Aguarde…':`Sugerir mais ${MORE}`}</button>}</div>}
     {group.items.length>0&&items.length>0&&<p>{road?.available?<><b>{number.format(road.km)} km, cerca de {drive(road.minutes)} dirigindo</b>, da base até a volta</>:road?<>{number.format(distance(path))} km em linha reta, da base até a volta</>:'Calculando o trajeto…'} · <a href={googleRoute(path)} target="_blank" rel="noopener noreferrer">Google Maps <ExternalLink size={12}/></a></p>}
     {shown&&!!road?.far&&<p className="plan-left">Há poste a mais de 500 m de qualquer rua do mapa. Confira o acesso e o GPS.</p>}
     {away>0&&<p className="plan-left">{away===items.length?'Não há ordem perto: a sugestão vem':`${orders(away)} ${away===1?'vem':'vêm'}`} de outras localidades, das mais próximas para as mais distantes.</p>}
     {group.left>0&&<p className="plan-left">{group.left===1?'Sobra':'Sobram'} {orders(group.left)} nos mesmos postes. Aumente “Ordens por equipe” para fazer tudo de uma vez.</p>}
     {shown&&group.items.length>0&&<ol>{group.items.map(item=><li key={item.order}><label><input type="checkbox" checked={!off.has(item.order)} disabled={!!busy} onChange={()=>setOff(previous=>{const next=new Set(previous);if(!next.delete(item.order))next.add(item.order);return next})}/><span><b>{item.order}</b><em>{item.type}</em>{item.priority&&<em>{item.priority}</em>}{item.far&&<em className="plan-far">Outra localidade</em>}{item.cents?<em>{money(item.cents)}</em>:null}
      <small>{item.description||'Sem descrição'} · {geoText(item.geo)}{item.al&&` · AL ${item.al}`} · {number.format(item.base_km)} km da base{item.road?` (${drive(item.base_min||0)})`:' em linha reta'}</small>{item.kind>0&&<small className="plan-back">Voltou em {br(item.last_date)}{item.reason&&`: ${item.reason}`}</small>}{item.recovered&&<small>Posição de outra ordem do mesmo poste</small>}</span></label></li>)}</ol>}
     {group.items.length>0&&<div className="plan-group-actions"><button type="button" className="primary" disabled={!!busy||!items.length} onClick={()=>void program(group)}>{busy===group.team?'Aguarde…':`Programar ${items.length}`}</button><button type="button" disabled={!!busy||!items.length} onClick={()=>onAdjust(items.map(item=>item.order),group.team,result.date)}>Ajustar antes</button><button type="button" disabled={!!busy} onClick={()=>void another(group)}><RefreshCw size={14}/> Outra região</button></div>}
    </article>})}
    {counts&&<details className="plan-out"><summary>O que ficou fora da sugestão</summary><ul>
     {counts.blocked>0&&<li><b>{number.format(counts.blocked)}</b> {blocked?'voltaram com impedimento e foram incluídas':'voltaram com impedimento e pedem solução antes'}: {result!.reasons.map(item=>`${item.name} (${item.total})`).join(', ')}.</li>}
     {counts.no_gps>0&&<li><b>{number.format(counts.no_gps)}</b> sem GPS na base de dados. A lista está no quadro “SEM GPS” do mapa.</li>}
     {counts.suspect>0&&<li><b>{number.format(counts.suspect)}</b> com GPS suspeito, longe do próprio alimentador: {result!.suspects.slice(0,8).map(item=>`${item.order} (${item.al}, ${item.km} km)`).join(', ')}.</li>}
     {counts.handoff>0&&<li><b>{number.format(counts.handoff)}</b> em repasse entre os programadores.</li>}
     {counts.no_team>0&&<li><b>{number.format(counts.no_team)}</b> de tipo que as equipes escolhidas não fazem, ou sem tipo.</li>}
    </ul><p>Trajeto pelas ruas do OpenStreetMap, saindo da base em Osório. O tempo é só de direção, sem trânsito nem serviço. A sugestão usa prioridade, tipo da equipe e proximidade. Não há distância máxima: quando a região acaba, ela segue para as localidades mais próximas. Confira antes de programar.</p></details>}
   </aside>
  </div>
 </div>;
}
