import {useEffect,useState} from 'react';
import {Navigation} from 'lucide-react';
export type Points=Record<string,[number,number]>;
/** Posição do poste de cada programação; só o celular pede. */
export function usePoints(ids:number[],active:boolean){
 const [points,setPoints]=useState<Points>({});
 const key=active?[...ids].sort((a,b)=>a-b).slice(0,200).join(','):'';
 useEffect(()=>{
  setPoints({});if(!key)return;
  const controller=new AbortController();
  void fetch('/api/program-services/points?ids='+key,{signal:controller.signal}).then(response=>response.ok?response.json():null)
   .then(data=>{if(data&&!controller.signal.aborted)setPoints(data.points)}).catch(()=>{/* sem posição, o botão não aparece */});
  return ()=>controller.abort();
 },[key]);
 return points;
}
export function PoleLink({point,order}:{point?:[number,number];order:string}){
 if(!point)return <span className="pole-link" data-empty>Sem GPS</span>;
 return <a className="pole-link" href={`https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${point[0]},${point[1]}`} target="_blank" rel="noopener noreferrer" aria-label={`Ir até o poste da ordem ${order} pelo mapa do celular`}><Navigation size={18} aria-hidden="true"/> Ir até o poste</a>;
}
