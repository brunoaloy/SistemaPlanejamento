import * as L from 'leaflet';

export type OrderSpot={lat:number;lng:number;color:string;lines:string[]};
type Box=[number,number,number,number];
const NEAR=15,LINES=6;
export const gps=(lat:number,lng:number)=>`${lat.toFixed(6)}, ${lng.toFixed(6)}`;
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
const hits=(a:Box,b:Box)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];

/** Aviso para os balões: a posição não é da ordem, veio do KML da rede. */
export const kmlNote=(geo:string)=>geo.endsWith('· KML')?'<br><i>Posição do KML da rede. Confira no local.</i>':'';
export const geoText=(geo:string)=>geo?'GEO '+geo:'SEM GPS';

/** Etiquetas com o GEO do poste ao lado do ponto, quando o mapa está perto.
 *  Só entra a que cabe sem cobrir outra etiqueta ou outro ponto; aproximando, as demais aparecem. */
export function orderTags(map:L.Map){
 const layer=L.layerGroup().addTo(map);let spots:OrderSpot[]=[];
 function draw(){
  layer.clearLayers();
  const zoom=map.getZoom();if(zoom<NEAR)return;
  const view=map.getBounds(),size=map.getSize(),merged=new Map<string,OrderSpot>();
  for(const spot of spots){
   if(!view.contains([spot.lat,spot.lng]))continue;
   const key=spot.lat+','+spot.lng,same=merged.get(key);
   merged.set(key,same?{...same,lines:[...new Set([...same.lines,...spot.lines])]}:spot);
  }
  const shown=[...merged.values()].map(spot=>({spot,at:map.latLngToContainerPoint([spot.lat,spot.lng])}));
  const dots=shown.map(({at})=>[at.x-7,at.y-7,at.x+7,at.y+7] as Box),taken:Box[]=[];
  shown.forEach(({spot,at},index)=>{
   const lines=spot.lines.length>LINES?[...spot.lines.slice(0,LINES-1),`e mais ${spot.lines.length-LINES+1}`]:spot.lines;
   const width=Math.ceil(Math.max(...lines.map(line=>line.length*7.8)))+20,height=lines.length*16+8;
   for(const [x,y] of [[12,-height/2],[-width-12,-height/2],[-width/2,-height-12],[-width/2,12]]){
    const box:Box=[at.x+x,at.y+y,at.x+x+width,at.y+y+height];
    if(box[0]<0||box[1]<0||box[2]>size.x||box[3]>size.y)continue;
    if(taken.some(other=>hits(box,other))||dots.some((dot,other)=>other!==index&&hits(box,dot)))continue;
    taken.push(box);
    L.marker([spot.lat,spot.lng],{interactive:false,keyboard:false,icon:L.divIcon({className:'order-tag',iconSize:[width,height],iconAnchor:[-x,-y],
     html:`<span style="border-color:${spot.color}">${lines.map(line=>`<b>${escape(line)}</b>`).join('')}</span>`})}).addTo(layer);
    break;
   }
  });
 }
 map.on('moveend',draw);
 return {set(next:OrderSpot[]){spots=next;draw()}};
}

export type LostOrder={order:string;geo:string;detail:string;picked?:boolean};
/** Quadro "SEM GPS" no canto do mapa: ordens sem coordenada na base, que não têm ponto para marcar. */
export function noGpsBox(map:L.Map,noun=['ordem','ordens']){
 const box=L.DomUtil.create('details','no-gps'),summary=L.DomUtil.create('summary','',box),list=L.DomUtil.create('ul','',box);
 const control=new L.Control({position:'topright'});control.onAdd=()=>box;control.addTo(map);
 L.DomEvent.disableClickPropagation(box);L.DomEvent.disableScrollPropagation(box);
 let orders:LostOrder[]=[],pick:((order:string)=>void)|undefined;
 function fill(){
  if(!box.open)return;
  const top=list.scrollTop;
  list.replaceChildren(...orders.map(item=>{
   const row=document.createElement('li'),target=pick?document.createElement('button'):row,name=document.createElement('b'),detail=document.createElement('small');
   if(target instanceof HTMLButtonElement){target.type='button';target.setAttribute('aria-pressed',String(!!item.picked));target.onclick=()=>pick?.(item.order);row.append(target)}
   name.textContent=`${item.order} · ${item.geo?'GEO '+item.geo:'sem GEO'}`;detail.textContent=item.detail;target.append(name,detail);
   return row;
  }));
  list.scrollTop=top;
 }
 box.addEventListener('toggle',fill);
 return {set(next:LostOrder[],onPick?:(order:string)=>void){
  orders=next;pick=onPick;box.hidden=!next.length;if(!next.length)box.open=false;
  summary.textContent=`SEM GPS · ${next.length.toLocaleString('pt-BR')} ${noun[next.length===1?0:1]}`;fill();
 }};
}
