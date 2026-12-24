import * as L from 'leaflet';

export type OrderSpot={lat:number;lng:number;color:string;lines:string[]};
type Box=[number,number,number,number];
const NUMBERS=15,DETAILS=17,LINES=6;
export const gps=(lat:number,lng:number)=>`${lat.toFixed(6)}, ${lng.toFixed(6)}`;
const escape=(value:string)=>value.replace(/[&<>"']/g,char=>`&#${char.charCodeAt(0)};`);
const hits=(a:Box,b:Box)=>a[0]<b[2]&&b[0]<a[2]&&a[1]<b[3]&&b[1]<a[3];

/** Etiquetas das ordens ao lado do ponto do GPS: de perto, o número; mais perto ainda, também as coordenadas.
 *  Só entra a que cabe sem cobrir outra etiqueta ou outro ponto; aproximando, as demais aparecem. */
export function orderTags(map:L.Map){
 const layer=L.layerGroup().addTo(map);let spots:OrderSpot[]=[];
 function draw(){
  layer.clearLayers();
  const zoom=map.getZoom();if(zoom<NUMBERS)return;
  const view=map.getBounds(),size=map.getSize(),merged=new Map<string,OrderSpot>();
  for(const spot of spots){
   if(!view.contains([spot.lat,spot.lng]))continue;
   const key=spot.lat+','+spot.lng,same=merged.get(key);
   merged.set(key,same?{...same,lines:[...same.lines,...spot.lines]}:spot);
  }
  const shown=[...merged.values()].map(spot=>({spot,at:map.latLngToContainerPoint([spot.lat,spot.lng])}));
  const dots=shown.map(({at})=>[at.x-7,at.y-7,at.x+7,at.y+7] as Box),taken:Box[]=[];
  shown.forEach(({spot,at},index)=>{
   const lines=spot.lines.length>LINES?[...spot.lines.slice(0,LINES-1),`e mais ${spot.lines.length-LINES+1}`]:spot.lines;
   const place=zoom>=DETAILS?gps(spot.lat,spot.lng):'';
   const width=Math.ceil(Math.max(...lines.map(line=>line.length*7.6),place.length*6.2))+18,height=lines.length*16+(place?15:0)+8;
   for(const [x,y] of [[12,-height/2],[-width-12,-height/2],[-width/2,-height-12],[-width/2,12]]){
    const box:Box=[at.x+x,at.y+y,at.x+x+width,at.y+y+height];
    if(box[0]<0||box[1]<0||box[2]>size.x||box[3]>size.y)continue;
    if(taken.some(other=>hits(box,other))||dots.some((dot,other)=>other!==index&&hits(box,dot)))continue;
    taken.push(box);
    L.marker([spot.lat,spot.lng],{interactive:false,keyboard:false,icon:L.divIcon({className:'order-tag',iconSize:[width,height],iconAnchor:[-x,-y],
     html:`<span style="border-color:${spot.color}">${lines.map(line=>`<b>${escape(line)}</b>`).join('')}${place?`<small>${place}</small>`:''}</span>`})}).addTo(layer);
    break;
   }
  });
 }
 map.on('moveend',draw);
 return {set(next:OrderSpot[]){spots=next;draw()}};
}
