export type ExtraPoint={id:number;occurrence:string;team_code:string;al:string;component_no:string;busbar:string;anomaly_description:string;defect_qty:string;si:string;locality:string;status:string;date:string;lat:number|null;lng:number|null;place:''|'sheet'|'pole'|'near'|'check'};
export const waiting=(item:ExtraPoint)=>item.status!=='Executado';
export const exact=(item:ExtraPoint)=>item.place==='sheet'||item.place==='pole';

// A ordem importa: "chave do poste" é chave; "substituir poste e cruzeta" é poste.
const RULES:[string,RegExp][]=[['Chave',/CHAVE|RELIGADOR/],['Transformador',/TRAFO|TRANSF/],['Poste',/POSTE/],['Poda',/PODA|ARVORE|GALHO|VEGETA/],['Cruzeta',/CRUZETA/],
 ['Cabo e conexão',/CABO|CONDUT|FASE|JUMP|EMENDA|CONEX|RAMAL|PASSAGEM/],['Isolador e para-raio',/ISOLAD|RAIO/]];
export function defect(text:string){
 const plain=text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
 return RULES.find(([,rule])=>rule.test(plain))?.[0]||(plain.trim()?'Outros':'Sem descrição');
}

// Uma ocorrência pode ter várias linhas (poste, cruzeta, cabo): conta uma vez só.
const event=(item:ExtraPoint)=>item.occurrence.replace(/\s+/g,' ').toUpperCase()||'#'+item.id;
export type Spot={lat:number;lng:number;items:ExtraPoint[];events:number};
/** Lugares com mais de uma ocorrência, só com posição exata. A célula tem uns 50 m. */
export function repeated(items:ExtraPoint[]):Spot[]{
 const cells=new Map<string,ExtraPoint[]>();
 for(const item of items){
  if(item.lat===null||item.lng===null||!exact(item))continue;
  const key=Math.round(item.lat/.0005)+'|'+Math.round(item.lng/.0005),list=cells.get(key);
  if(list)list.push(item);else cells.set(key,[item]);
 }
 return [...cells.values()].map(list=>({lat:list[0].lat!,lng:list[0].lng!,items:list,events:new Set(list.map(event)).size})).filter(spot=>spot.events>1).sort((a,b)=>b.events-a.events||b.items.length-a.items.length);
}
