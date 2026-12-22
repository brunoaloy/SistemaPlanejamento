export type BulkDraft={at:number;team:string;date:string;intervention:string;support:boolean;supportTeams:string[];text:string;previewed:string|null;items:{order:string;si:string;shutdown:string|null}[]};
export type ReturnDraft={at:number;targets:{id:number;revision:number}[];paste:string};

const LIFE=7*24*60*60000;
const recent=(value:unknown):value is {at:number}=>!!value&&typeof value==='object'&&typeof (value as {at:unknown}).at==='number'&&Date.now()-(value as {at:number}).at<LIFE;

// Rascunho velho ou de formato desconhecido é tratado como se não existisse.
export function isBulkDraft(value:unknown):value is BulkDraft|null{
 if(value===null)return true;
 if(!recent(value))return false;
 const draft=value as BulkDraft;
 return [draft.team,draft.date,draft.intervention,draft.text].every(field=>typeof field==='string')&&(draft.previewed===null||typeof draft.previewed==='string')
  &&Array.isArray(draft.supportTeams)&&Array.isArray(draft.items)&&draft.items.every(item=>typeof item?.order==='string'&&typeof item.si==='string');
}
export function isReturnDraft(value:unknown):value is ReturnDraft|null{
 if(value===null)return true;
 if(!recent(value))return false;
 const draft=value as ReturnDraft;
 return typeof draft.paste==='string'&&Array.isArray(draft.targets)&&draft.targets.length>0&&draft.targets.every(target=>Number.isInteger(target?.id)&&Number.isInteger(target.revision));
}
export function draftTime(at:number){
 const date=new Date(at),time=date.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});
 return date.toDateString()===new Date().toDateString()?`hoje às ${time}`:`${date.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})} às ${time}`;
}
