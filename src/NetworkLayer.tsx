import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import * as L from 'leaflet';
import {gps} from './orderTags';

type Phase='tri'|'bi'|'mono';
type Feeder={name:string;km:Partial<Record<Phase,number>>;equipment:Record<string,number>;bounds:[[number,number],[number,number]];center:[number,number]};
type Detail={lines:Partial<Record<Phase,[string,[number,number][]][]>>;equipment:Record<string,[string,number,number][]>};
const phases:Record<Phase,{name:string;color:string;weight:number}>={tri:{name:'Trifásica',color:'#b91c1c',weight:3.5},bi:{name:'Bifásica',color:'#7e22ce',weight:3},mono:{name:'Monofásica',color:'#0369a1',weight:2.5}};
const kinds:Record<string,{name:string;one:string;tag:string;color:string}>={
 trafo:{name:'Transformadores',one:'Transformador',tag:'TR',color:'#92400e'},
 religador:{name:'Religadores',one:'Religador',tag:'RL',color:'#be123c'},
 faca:{name:'Chaves faca',one:'Chave faca',tag:'CF',color:'#1d4ed8'},
 fusivel:{name:'Chaves fusível',one:'Chave fusível',tag:'FU',color:'#0f766e'},
 repetidora:{name:'Chaves repetidoras',one:'Chave repetidora',tag:'RP',color:'#4d7c0f'},
 telecomandada:{name:'Chaves telecomandadas',one:'Chave telecomandada',tag:'TC',color:'#6d28d9'},
 chave:{name:'Outras chaves',one:'Chave',tag:'CH',color:'#475569'},
 loop:{name:'Loop automation',one:'Loop automation',tag:'LA',color:'#a21caf'},
 capacitor:{name:'Capacitores',one:'Capacitor',tag:'CP',color:'#a16207'},
 regulador:{name:'Reguladores',one:'Regulador',tag:'RG',color:'#0e7490'},
 rebaixadora:{name:'Rebaixadoras',one:'Rebaixadora',tag:'RB',color:'#334155'}};
const BADGES=350,NEAR=14;
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
const plain=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,'');
const isStation=(name:string)=>name.endsWith('-');
const label=(name:string)=>isStation(name)?`Subestação ${name.slice(0,-1)}`:name;
/** "213530030 - 10" é número e potência no transformador, número e elo na chave fusível. */
function describe(kind:string,text:string){
 const [,code,extra]=text.match(/^(.*?)\s+-\s*(.*)$/)||['',text,''];
 return [code,!extra||extra==='X'?'':kind==='trafo'?`${extra} kVA`:`elo ${extra}`];
}
const toggled=<T,>(set:Set<T>,item:T)=>{const next=new Set(set);if(!next.delete(item))next.add(item);return next};

/** Quadro "Rede" no canto do mapa: traçado dos alimentadores por fase e os equipamentos, vindos do KML. */
export default function NetworkLayer({map}:{map:L.Map|null}){
 const [host,setHost]=useState<HTMLElement|null>(null),[open,setOpen]=useState(false),[feeders,setFeeders]=useState<Feeder[]|null>(null),[error,setError]=useState('');
 const [chosen,setChosen]=useState<Set<string>>(new Set()),[shownPhases,setPhases]=useState<Set<Phase>>(new Set(['tri','bi','mono'])),[shownKinds,setKinds]=useState<Set<string>>(new Set()),[stations,setStations]=useState(false);
 const [search,setSearch]=useState(''),[details,setDetails]=useState<Record<string,Detail>>({}),[busy,setBusy]=useState(false);
 const lines=useRef<L.FeatureGroup|null>(null),points=useRef<L.FeatureGroup|null>(null);
 useEffect(()=>{
  if(!map)return;
  const box=L.DomUtil.create('div','network-box'),control=new L.Control({position:'topleft'});
  control.onAdd=()=>box;control.addTo(map);L.DomEvent.disableClickPropagation(box);L.DomEvent.disableScrollPropagation(box);
  // Abaixo das ordens: a rede é o fundo, as ordens continuam clicáveis.
  if(!map.getPane('network'))map.createPane('network').style.zIndex='350';
  lines.current=L.featureGroup().addTo(map);points.current=L.featureGroup().addTo(map);setHost(box);
  return ()=>{setHost(null);lines.current=null;points.current=null};
 },[map]);
 useEffect(()=>{
  if(!open||feeders)return;
  const controller=new AbortController();
  void fetch('/api/map/network',{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error);setFeeders(result.feeders);setError('')}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível carregar a rede.')});
  return ()=>controller.abort();
 },[open,feeders]);
 const wanted=useMemo(()=>[...chosen].sort(),[chosen]);
 useEffect(()=>{
  const missing=wanted.filter(name=>!details[name]).slice(0,20);if(!missing.length){setBusy(false);return}
  const controller=new AbortController();setBusy(true);
  void fetch('/api/map/network?'+missing.map(name=>'feeder='+encodeURIComponent(name)).join('&'),{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error);setDetails(previous=>({...previous,...result.network}));setError('')})
   .catch(()=>{if(!controller.signal.aborted){setBusy(false);setError('Não foi possível carregar o traçado. Desmarque e marque de novo.')}});
  return ()=>controller.abort();
 },[wanted,details]);
 // O mapa por área desenha tudo num só canvas; nos outros, a rede tem o seu, abaixo das ordens.
 const renderer=useRef<L.Renderer|undefined>(undefined);
 const style=()=>{if(!map||map.options.preferCanvas)return {};renderer.current??=L.canvas({pane:'network',tolerance:4});return {pane:'network',renderer:renderer.current}};
 useEffect(()=>{renderer.current=undefined},[map]);
 useEffect(()=>{
  const target=lines.current;if(!target)return;target.clearLayers();
  for(const name of wanted)for(const phase of ['mono','bi','tri'] as Phase[]){
   if(!shownPhases.has(phase))continue;
   for(const [cable,path] of details[name]?.lines[phase]||[])
    L.polyline(path,{...style(),color:phases[phase].color,weight:phases[phase].weight,opacity:.8}).bindTooltip(`<b>${escape(label(name))}</b><br>Rede ${phases[phase].name.toLowerCase()} · cabo ${escape(cable)}`,{sticky:true}).addTo(target);
  }
  target.bringToBack();
 },[host,wanted,details,shownPhases]);
 useEffect(()=>{
  const target=points.current;if(!map||!target)return;
  function draw(){
   if(!map||!target)return;target.clearLayers();
   const view=map.getBounds(),inside:[string,string,string,number,number][]=[];
   for(const name of wanted)for(const kind of shownKinds)for(const [text,lat,lng] of details[name]?.equipment[kind]||[])if(view.contains([lat,lng]))inside.push([name,kind,text,lat,lng]);
   for(const [name,kind,text,lat,lng] of inside){
    const info=kinds[kind],[code,extra]=describe(kind,text),html=`<b>${info.one} ${escape(code)}</b><br>${extra?escape(extra)+' · ':''}${escape(label(name))}<br>GPS ${gps(lat,lng)}`;
    // Com muitos na tela, pontos simples; aproximando, a sigla logo abaixo do poste, sem cobrir a ordem que estiver nele.
    const marker=inside.length>BADGES||map.getZoom()<NEAR?L.circleMarker([lat,lng],{...style(),radius:4,weight:1,color:'#fff',fillColor:info.color,fillOpacity:1}):L.marker([lat,lng],{keyboard:false,zIndexOffset:-1000,icon:L.divIcon({className:'network-badge',html:`<span style="background:${info.color}">${info.tag}</span>`,iconSize:[22,16],iconAnchor:[11,-7]})});
    marker.bindTooltip(html).bindPopup(html).addTo(target);
   }
   if(stations)for(const feeder of feeders||[])if(isStation(feeder.name))
    L.marker(feeder.center,{keyboard:false,icon:L.divIcon({className:'network-badge station',html:`<span>SE ${escape(feeder.name.slice(0,-1))}</span>`,iconSize:[64,22],iconAnchor:[32,11]})}).bindTooltip(`<b>${escape(label(feeder.name))}</b><br>GPS ${gps(...feeder.center)}`).addTo(target);
  }
  draw();map.on('moveend',draw);return ()=>{map.off('moveend',draw)};
 },[host,wanted,details,shownKinds,stations,feeders]);
 function choose(names:string[],on:boolean){
  setChosen(previous=>{const next=new Set(previous);names.forEach(name=>on?next.add(name):next.delete(name));return next});
  const areas=(feeders||[]).filter(feeder=>names.includes(feeder.name)).map(feeder=>L.latLngBounds(feeder.bounds));
  // Vai até o alimentador escolhido quando ele está fora da tela ou pequeno demais para enxergar.
  const visible=(area:L.LatLngBounds)=>map!.getBounds().intersects(area)&&map!.latLngToContainerPoint(area.getSouthWest()).distanceTo(map!.latLngToContainerPoint(area.getNorthEast()))>250;
  if(on&&map&&areas.length&&!areas.some(visible))map.fitBounds(areas.reduce((all,area)=>all.extend(area),L.latLngBounds(areas[0].getSouthWest(),areas[0].getNorthEast())),{padding:[30,30]});
 }
 function seeStations(){
  const next=!stations;setStations(next);
  const spots=(feeders||[]).filter(feeder=>isStation(feeder.name)).map(feeder=>feeder.center);
  if(next&&map&&spots.length&&!spots.some(spot=>map.getBounds().contains(spot)))map.fitBounds(L.latLngBounds(spots),{padding:[40,40]});
 }
 if(!host)return null;
 const found=(feeders||[]).filter(feeder=>plain(label(feeder.name)).includes(plain(search))),selected=(feeders||[]).filter(feeder=>chosen.has(feeder.name));
 const total=(kind:string)=>selected.reduce((sum,feeder)=>sum+(feeder.equipment[kind]||0),0),length=(phase:Phase)=>selected.reduce((sum,feeder)=>sum+(feeder.km[phase]||0),0);
 return createPortal(<>
  <button type="button" className="network-toggle" aria-expanded={open} onClick={()=>setOpen(!open)}>Rede{chosen.size>0&&` · ${chosen.size}`}</button>
  {open&&<div className="network-panel" aria-busy={busy||!feeders}>
   {error&&<p role="alert">{error}</p>}
   {!feeders&&!error&&<p>Carregando…</p>}
   {feeders&&!feeders.length&&<p>A rede ainda não foi carregada no sistema.</p>}
   {feeders&&feeders.length>0&&<>
    <fieldset><legend>Alimentadores</legend>
     <input type="search" placeholder="Buscar, ex.: PIN-7" aria-label="Buscar alimentador" value={search} onChange={event=>setSearch(event.target.value)}/>
     <div className="network-actions">{search.trim()&&found.length>0&&<button type="button" onClick={()=>choose(found.map(feeder=>feeder.name),true)}>Marcar os da busca ({found.length})</button>}{chosen.size>0&&<button type="button" onClick={()=>setChosen(new Set())}>Limpar</button>}</div>
     <div className="network-list">{found.map(feeder=><label key={feeder.name}><input type="checkbox" checked={chosen.has(feeder.name)} onChange={event=>choose([feeder.name],event.target.checked)}/>{label(feeder.name)}</label>)}{!found.length&&<p>Nenhum alimentador com esse nome.</p>}</div>
    </fieldset>
    <fieldset><legend>Rede</legend>{(Object.keys(phases) as Phase[]).map(phase=><label key={phase}><input type="checkbox" checked={shownPhases.has(phase)} onChange={()=>setPhases(toggled(shownPhases,phase))}/><i style={{background:phases[phase].color}}/>{phases[phase].name}{chosen.size>0&&<small>{number.format(length(phase))} km</small>}</label>)}</fieldset>
    <fieldset><legend>Equipamentos</legend>
     <label><input type="checkbox" checked={stations} onChange={seeStations}/><b className="network-tag" style={{background:'#111827'}}>SE</b>Subestações<small>{feeders.filter(feeder=>isStation(feeder.name)).length}</small></label>
     {Object.entries(kinds).map(([kind,info])=><label key={kind}><input type="checkbox" checked={shownKinds.has(kind)} onChange={()=>setKinds(toggled(shownKinds,kind))}/><b className="network-tag" style={{background:info.color}}>{info.tag}</b>{info.name}{chosen.size>0&&<small>{number.format(total(kind))}</small>}</label>)}
     {!chosen.size&&shownKinds.size>0&&<p role="status">Escolha um alimentador para ver os equipamentos.</p>}
    </fieldset></>}
  </div>}
 </>,host);
}
