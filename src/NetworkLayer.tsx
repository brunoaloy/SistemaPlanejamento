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
// Desenhos inspirados nos símbolos de diagrama elétrico, em 16 x 16.
const shapes:Record<string,string>={
 trafo:'<circle cx="8" cy="5" r="4"/><circle cx="8" cy="11" r="4"/>',
 religador:'<path d="M12.8 6A5.2 5.2 0 1 0 13.2 9"/><path d="M13.4 2.6V6.2H9.8"/>',
 faca:'<path d="M1 11h3M12 11h3M4 11l7-6.5"/><circle cx="4" cy="11" r=".9"/><circle cx="12" cy="11" r=".9"/>',
 fusivel:'<path d="M1 8h2.5M12.5 8H15"/><rect x="3.5" y="5" width="9" height="6" rx="1"/><path d="M3.5 8h9"/>',
 repetidora:'<rect x="2.5" y="2.2" width="11" height="4.4" rx="1"/><rect x="2.5" y="9.4" width="11" height="4.4" rx="1"/><path d="M2.5 4.4h11M2.5 11.6h11"/>',
 telecomandada:'<path d="M1 13h3M12 13h3M4 13l6.5-4.5M5 5.2a4.5 4.5 0 0 1 6 0M3 2.8a7.4 7.4 0 0 1 10 0"/>',
 chave:'<path d="M1 11h4M11 11h4M5 11l6-6"/>',
 loop:'<path d="M3 7a5 5 0 0 1 9-2M13 9a5 5 0 0 1-9 2M12.4 1.8V5.2H9M3.6 14.2v-3.4H7"/>',
 capacitor:'<path d="M1 8h5.4M9.6 8H15M6.4 3v10M9.6 3v10"/>',
 regulador:'<circle cx="8" cy="8" r="4.4"/><path d="M2.5 13.5l11-11M9.8 2.5h3.7v3.7"/>',
 rebaixadora:'<circle cx="5.4" cy="5.6" r="3.2"/><circle cx="5.4" cy="10.4" r="3.2"/><path d="M12.6 3v9.4M10.4 10.2l2.2 2.4 2.2-2.4"/>',
 station:'<path d="M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z" fill="currentColor"/>'};
const symbol=(kind:string)=>`<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shapes[kind]}</svg>`;
const Tag=({kind,text,color}:{kind:string;text:string;color:string})=><b className="network-tag" style={{background:color}}><i dangerouslySetInnerHTML={{__html:symbol(kind)}}/>{text}</b>;
const TAG=40,TALL=18;
// O começo do nome do alimentador é a região; "areas" são os nomes dela na base de dados.
const regions:Record<string,{name:string;areas:string[]}>={
 ASA:{name:'Arroio do Sal',areas:['ARROIO DO SAL']},ATL:{name:'Atlântida',areas:['ATLANTIDA']},ATL2:{name:'Atlântida 2',areas:[]},ATS:{name:'Atlântida Sul',areas:['ATLANTIDA SUL']},
 CPN:{name:'Capão Novo',areas:['CAPAO NOVO']},MOS:{name:'Mostardas',areas:['MOSTARDAS']},OSO1:{name:'Osório 1',areas:['OSORIO 1']},OSO2:{name:'Osório 2',areas:['OSORIO 2']},PIN:{name:'Pinhal',areas:['PINHAL']},
 PMR:{name:'Palmares do Sul',areas:['PALMARES DO SUL']},SAO:{name:'Santo Antônio',areas:['SANTO ANTONIO']},TAR:{name:'Terra de Areia',areas:['TERRA DE AREIA']},TOR:{name:'Torres',areas:['TORRES 1','TORRES']},TRA:{name:'Tramandaí',areas:['TRAMANDAI']}};
const regionOf=(feeder:string)=>feeder.split('-')[0];
const BADGES=350,NEAR=14,NAMES=16,FEW=40,ROWS=150;
const number=new Intl.NumberFormat('pt-BR',{maximumFractionDigits:1});
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
const plain=(value:string)=>value.toUpperCase().replace(/[^A-Z0-9]/g,'');
const isStation=(name:string)=>name.endsWith('-');
const label=(name:string)=>isStation(name)?`Subestação ${regions[regionOf(name)]?.name||name.slice(0,-1)}`:name;
/** "213530030 - 10" é número e potência no transformador, número e elo na chave fusível. */
function describe(kind:string,text:string){
 const [,code,extra]=text.match(/^(.*?)\s+-\s*(.*)$/)||['',text,''];
 return [code,!extra||extra==='X'?'':kind==='trafo'?`${extra} kVA`:`elo ${extra}`];
}
type Equipment={id:string;feeder:string;kind:string;code:string;extra:string;lat:number;lng:number};
const balloon=(item:Equipment)=>`<b>${kinds[item.kind].one} ${escape(item.code)}</b><br>${item.extra?escape(item.extra)+' · ':''}${escape(label(item.feeder))}<br>GPS ${gps(item.lat,item.lng)}`;
const toggled=<T,>(set:Set<T>,item:T)=>{const next=new Set(set);if(!next.delete(item))next.add(item);return next};

/** Quadro "Rede" no canto do mapa: traçado dos alimentadores por fase e os equipamentos, vindos do KML.
 *  area é a região já filtrada na tela, com o nome da base de dados. */
export default function NetworkLayer({map,area=''}:{map:L.Map|null;area?:string}){
 const [host,setHost]=useState<HTMLElement|null>(null),[open,setOpen]=useState(false),[feeders,setFeeders]=useState<Feeder[]|null>(null),[error,setError]=useState('');
 const [chosen,setChosen]=useState<Set<string>>(new Set()),[shownPhases,setPhases]=useState<Set<Phase>>(new Set(['tri','bi','mono'])),[shownKinds,setKinds]=useState<Set<string>>(new Set()),[stations,setStations]=useState(false);
 // Um equipamento aparece quando o tipo está marcado, salvo os desmarcados um a um; com o tipo desmarcado, só os marcados um a um.
 const [region,setRegion]=useState(''),[except,setExcept]=useState<Set<string>>(new Set()),[expanded,setExpanded]=useState<Set<string>>(new Set()),[wantedCode,setWantedCode]=useState('');
 const [search,setSearch]=useState(''),[details,setDetails]=useState<Record<string,Detail>>({}),[busy,setBusy]=useState(false);
 const [space,setSpace]=useState({width:310,height:400});
 const lines=useRef<L.FeatureGroup|null>(null),points=useRef<L.FeatureGroup|null>(null);
 useEffect(()=>{
  if(!map)return;
  const box=L.DomUtil.create('div','network-box'),control=new L.Control({position:'topleft'});
  control.onAdd=()=>box;control.addTo(map);L.DomEvent.disableClickPropagation(box);L.DomEvent.disableScrollPropagation(box);
  // Abaixo das ordens: a rede é o fundo, as ordens continuam clicáveis.
  if(!map.getPane('network'))map.createPane('network').style.zIndex='350';
  lines.current=L.featureGroup().addTo(map);points.current=L.featureGroup().addTo(map);setHost(box);
  const measure=()=>setSpace({width:map.getSize().x-20,height:Math.max(180,map.getSize().y-145)});measure();map.on('resize',measure);
  return ()=>{map.off('resize',measure);setHost(null);lines.current=null;points.current=null};
 },[map]);
 useEffect(()=>{
  if(!open||feeders)return;
  const controller=new AbortController();
  void fetch('/api/map/network',{signal:controller.signal}).then(async response=>{const result=await response.json();if(!response.ok)throw Error(result.error);setFeeders(result.feeders);setError('')}).catch(()=>{if(!controller.signal.aborted)setError('Não foi possível carregar a rede.')});
  return ()=>controller.abort();
 },[open,feeders]);
 const wanted=useMemo(()=>[...chosen].sort(),[chosen]);
 useEffect(()=>{const code=Object.keys(regions).find(key=>regions[key].areas.includes(area));if(feeders&&code)applyRegion(code,false)},[area,feeders]);
 const equipment=useMemo(()=>{
  const all:Record<string,Equipment[]>={};
  for(const name of wanted)for(const [kind,list] of Object.entries(details[name]?.equipment||{}))list.forEach(([text,lat,lng],index)=>{const [code,extra]=describe(kind,text);(all[kind]??=[]).push({id:`${name}|${kind}|${index}`,feeder:name,kind,code,extra,lat,lng})});
  return all;
 },[wanted,details]);
 const isShown=(item:Equipment)=>shownKinds.has(item.kind)!==except.has(item.id);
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
   const view=map.getBounds(),zoom=map.getZoom(),inside=Object.values(equipment).flatMap(list=>list.filter(item=>isShown(item)&&view.contains([item.lat,item.lng])));
   // Nomes que se cobririam ficam de fora; aproximando o mapa, aparecem.
   const taken:[number,number,number,number][]=[],free=(x:number,y:number,width:number,height:number)=>{
    if(taken.some(box=>x<box[2]&&box[0]<x+width&&y<box[3]&&box[1]<y+height))return false;
    taken.push([x,y,x+width,y+height]);return true;
   };
   const few=inside.length<=FEW,dots=!few&&(inside.length>BADGES||zoom<NEAR);
   if(stations)for(const feeder of feeders||[])if(isStation(feeder.name)&&view.contains(feeder.center)){const at=map.latLngToContainerPoint(feeder.center);taken.push([at.x-40,at.y-11,at.x+40,at.y+11])}
   if(!dots)for(const item of inside){const at=map.latLngToContainerPoint([item.lat,item.lng]);taken.push([at.x-TAG/2,at.y+7,at.x+TAG/2,at.y+7+TALL])}
   // O quadro aberto cobre a esquerda do mapa: o nome procura lugar no que sobra.
   const west=open&&map.getSize().x>=700?map.containerPointToLatLng([325,0]).lng:-180;
   for(const name of wanted){
    // O nome vai no trecho visível mais central do alimentador, dando preferência ao tronco trifásico.
    const lines=details[name]?.lines,path=(['tri','bi','mono'] as Phase[]).filter(phase=>shownPhases.has(phase)).map(phase=>(lines?.[phase]||[]).flatMap(line=>line[1]).filter(point=>point[1]>west&&view.contains(point))).find(points=>points.length);
    if(!path)continue;
    const middle=(axis:0|1)=>path.map(point=>point[axis]).sort((a,b)=>a-b)[path.length>>1],lat=middle(0),lng=middle(1);
    const spot=path.reduce((best,point)=>(point[0]-lat)**2+(point[1]-lng)**2<(best[0]-lat)**2+(best[1]-lng)**2?point:best);
    const text=isStation(name)?`SE ${name.slice(0,-1)}`:name,width=text.length*8+16,at=map.latLngToContainerPoint(spot);
    if(isStation(name)&&stations)continue;
    const shift=[[0,0],[0,-25],[0,25],[width,0],[-width,0],[width,-25],[-width,25],[0,-50],[0,50],[width,25],[-width,-25]].find(([x,y])=>free(at.x+x-width/2,at.y+y-11,width,22));
    if(!shift)continue;
    L.marker(spot,{interactive:false,keyboard:false,zIndexOffset:500,icon:L.divIcon({className:'network-name',html:`<span>${escape(text)}</span>`,iconSize:[width,22],iconAnchor:[width/2-shift[0],11-shift[1]]})}).addTo(target);
   }
   for(const item of inside){
    const info=kinds[item.kind],{lat,lng}=item,html=balloon(item);
    // Com muitos na tela, pontos simples; aproximando, a sigla logo abaixo do poste, sem cobrir a ordem que estiver nele.
    if(dots){L.circleMarker([lat,lng],{...style(),radius:4,weight:1,color:'#fff',fillColor:info.color,fillOpacity:1}).bindTooltip(html).bindPopup(html).addTo(target);continue}
    const at=map.latLngToContainerPoint([lat,lng]),full=TAG+item.code.length*7+10,named=(few||zoom>=NAMES)&&free(at.x+TAG/2+1,at.y+7,full-TAG-1,TALL);
    L.marker([lat,lng],{keyboard:false,zIndexOffset:-1000,icon:L.divIcon({className:'network-badge',html:`<span style="background:${info.color}">${symbol(item.kind)}${info.tag}</span>${named?`<b style="border-color:${info.color}">${escape(item.code)}</b>`:''}`,iconSize:[named?full:TAG,TALL],iconAnchor:[TAG/2,-7]})}).bindTooltip(html).bindPopup(html).addTo(target);
   }
   if(stations)for(const feeder of feeders||[])if(isStation(feeder.name))
    L.marker(feeder.center,{keyboard:false,icon:L.divIcon({className:'network-badge station',html:`<span>${symbol('station')}SE ${escape(feeder.name.slice(0,-1))}</span>`,iconSize:[80,22],iconAnchor:[40,11]})}).bindTooltip(`<b>${escape(label(feeder.name))}</b><br>GPS ${gps(...feeder.center)}`).addTo(target);
  }
  draw();map.on('moveend',draw);return ()=>{map.off('moveend',draw)};
 },[host,equipment,shownKinds,except,stations,feeders,wanted,details,shownPhases,open]);
 function choose(names:string[],on:boolean){
  setChosen(previous=>{const next=new Set(previous);names.forEach(name=>on?next.add(name):next.delete(name));return next});
  const areas=(feeders||[]).filter(feeder=>names.includes(feeder.name)).map(feeder=>L.latLngBounds(feeder.bounds));
  // Vai até o alimentador escolhido quando ele está fora da tela ou pequeno demais para enxergar.
  const visible=(area:L.LatLngBounds)=>map!.getBounds().intersects(area)&&map!.latLngToContainerPoint(area.getSouthWest()).distanceTo(map!.latLngToContainerPoint(area.getNorthEast()))>250;
  if(on&&map&&areas.length&&!areas.some(visible))map.fitBounds(areas.reduce((all,area)=>all.extend(area),L.latLngBounds(areas[0].getSouthWest(),areas[0].getNorthEast())),{padding:[30,30]});
 }
 function applyRegion(code:string,move:boolean){
  setRegion(code);setSearch('');setWantedCode('');setExcept(new Set());setChosen(new Set());
  const names=(feeders||[]).filter(feeder=>regionOf(feeder.name)===code).map(feeder=>feeder.name);
  if(!code)return;
  if(move)choose(names,true);else setChosen(new Set(names));
 }
 function toggleKind(kind:string){setKinds(toggled(shownKinds,kind));setExcept(previous=>new Set([...previous].filter(id=>id.split('|')[1]!==kind)))}
 function goTo(item:Equipment){
  if(!isShown(item))setExcept(previous=>toggled(previous,item.id));
  if(!map)return;
  // O quadro cobre o lado esquerdo: no computador o ponto vai para o meio do que sobra; no celular o quadro fecha.
  const narrow=map.getSize().x<700;if(narrow)setOpen(false);
  map.setView(map.unproject(map.project([item.lat,item.lng],18).subtract([narrow?0:170,40]),18),18);map.openPopup(balloon(item),[item.lat,item.lng]);
 }
 function seeStations(){
  const next=!stations;setStations(next);
  const spots=(feeders||[]).filter(feeder=>isStation(feeder.name)).map(feeder=>feeder.center);
  if(next&&map&&spots.length&&!spots.some(spot=>map.getBounds().contains(spot)))map.fitBounds(L.latLngBounds(spots),{padding:[40,40]});
 }
 if(!host)return null;
 const found=(feeders||[]).filter(feeder=>(!region||regionOf(feeder.name)===region)&&plain(label(feeder.name)).includes(plain(search))),selected=(feeders||[]).filter(feeder=>chosen.has(feeder.name));
 const total=(kind:string)=>selected.reduce((sum,feeder)=>sum+(feeder.equipment[kind]||0),0),length=(phase:Phase)=>selected.reduce((sum,feeder)=>sum+(feeder.km[phase]||0),0);
 return createPortal(<>
  <button type="button" className="network-toggle" aria-expanded={open} onClick={()=>setOpen(!open)}>Rede{chosen.size>0&&` · ${chosen.size}`}</button>
  {open&&<div className="network-panel" style={{width:Math.min(310,space.width),maxHeight:Math.min(560,space.height)}} aria-busy={busy||!feeders}>
   {error&&<p role="alert">{error}</p>}
   {!feeders&&!error&&<p>Carregando…</p>}
   {feeders&&!feeders.length&&<p>A rede ainda não foi carregada no sistema.</p>}
   {feeders&&feeders.length>0&&<>
    <fieldset><legend>Região</legend><select aria-label="Região da rede" value={region} onChange={event=>applyRegion(event.target.value,true)}><option value="">Todas</option>{Object.entries(regions).filter(([code])=>feeders.some(feeder=>regionOf(feeder.name)===code)).map(([code,item])=><option key={code} value={code}>{item.name} ({code})</option>)}</select></fieldset>
    <fieldset><legend>Alimentadores</legend>
     <input type="search" placeholder="Buscar, ex.: PIN-7" aria-label="Buscar alimentador" value={search} onChange={event=>setSearch(event.target.value)}/>
     <div className="network-actions">{search.trim()&&found.length>0&&<button type="button" onClick={()=>choose(found.map(feeder=>feeder.name),true)}>Marcar os da busca ({found.length})</button>}{chosen.size>0&&<button type="button" onClick={()=>setChosen(new Set())}>Limpar</button>}</div>
     <div className="network-list">{found.map(feeder=><label key={feeder.name}><input type="checkbox" checked={chosen.has(feeder.name)} onChange={event=>choose([feeder.name],event.target.checked)}/>{label(feeder.name)}</label>)}{!found.length&&<p>Nenhum alimentador com esse nome.</p>}</div>
    </fieldset>
    <fieldset><legend>Rede</legend>{(Object.keys(phases) as Phase[]).map(phase=><label key={phase}><input type="checkbox" checked={shownPhases.has(phase)} onChange={()=>setPhases(toggled(shownPhases,phase))}/><i style={{background:phases[phase].color}}/>{phases[phase].name}{chosen.size>0&&<small>{number.format(length(phase))} km</small>}</label>)}</fieldset>
    <fieldset><legend>Equipamentos</legend>
     <label><input type="checkbox" checked={stations} onChange={seeStations}/><Tag kind="station" text="SE" color="#111827"/>Subestações<small>{feeders.filter(feeder=>isStation(feeder.name)).length}</small></label>
     {!chosen.size&&<p role="status">Escolha uma região ou um alimentador para ver os equipamentos.</p>}
     {chosen.size>0&&<input type="search" placeholder="Buscar equipamento pelo número" aria-label="Buscar equipamento" value={wantedCode} onChange={event=>setWantedCode(event.target.value)}/>}
     {Object.entries(kinds).filter(([kind])=>!chosen.size||total(kind)>0).map(([kind,info])=>{
      const items=equipment[kind]||[],query=plain(wantedCode),matches=query?items.filter(item=>plain(item.code).includes(query)):items,listed=chosen.size>0&&(query?matches.length>0:expanded.has(kind));
      if(query&&!matches.length)return null;
      const on=items.filter(isShown).length;
      return <div key={kind} className="network-kind"><div><label><input type="checkbox" disabled={!chosen.size} checked={on>0&&on===items.length} ref={input=>{if(input)input.indeterminate=on>0&&on<items.length}} onChange={()=>toggleKind(kind)}/><Tag kind={kind} text={info.tag} color={info.color}/>{info.name}</label>
       {chosen.size>0&&<button type="button" disabled={!!query} aria-expanded={listed} aria-label={`Ver a lista de ${info.name.toLowerCase()}`} onClick={()=>setExpanded(toggled(expanded,kind))}>{number.format(query?matches.length:total(kind))} {listed?'▴':'▾'}</button>}</div>
       {listed&&<ul>{matches.slice(0,ROWS).map(item=><li key={item.id}><input type="checkbox" aria-label={`Mostrar ${info.one.toLowerCase()} ${item.code}`} checked={isShown(item)} onChange={()=>setExcept(toggled(except,item.id))}/><button type="button" title="Ir até ele no mapa" onClick={()=>goTo(item)}>{item.code}<small>{item.extra&&item.extra+' · '}{label(item.feeder)}</small></button></li>)}{matches.length>ROWS&&<li><p>Mostrando {ROWS} de {number.format(matches.length)}. Busque pelo número para achar os outros.</p></li>}</ul>}</div>})}
     {!!plain(wantedCode)&&chosen.size>0&&!Object.values(equipment).some(list=>list.some(item=>plain(item.code).includes(plain(wantedCode))))&&<p>Nenhum equipamento com esse número nos alimentadores marcados.</p>}
    </fieldset></>}
  </div>}
 </>,host);
}
