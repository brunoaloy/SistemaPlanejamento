import type L from 'leaflet';
/** Fecha o mapa mesmo no meio do zoom: o Leaflet ainda tentaria terminar a animação num mapa que já não existe. */
export function closeMap(map:L.Map|null){
 if(!map)return;
 (map as unknown as {_animatingZoom:boolean})._animatingZoom=false;
 map.remove();
}
