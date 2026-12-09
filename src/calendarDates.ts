export const DAYS=['Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'];
export const monday=(d:Date)=>{const x=new Date(d);x.setHours(12,0,0,0);x.setDate(x.getDate()-((x.getDay()+6)%7));return x};
export const iso=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
export const todayISO=()=>iso(new Date());
export const br=(s:string)=>s?new Date(`${s}T12:00:00`).toLocaleDateString('pt-BR'):'—';
export function isoWeekInfo(date:Date){const d=new Date(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()));d.setUTCDate(d.getUTCDate()+4-(d.getUTCDay()||7));const year=d.getUTCFullYear();const yearStart=new Date(Date.UTC(year,0,1));const week=Math.ceil((((d.getTime()-yearStart.getTime())/86400000)+1)/7);return {year,week}}
