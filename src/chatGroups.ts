export type ChatChannel='tickets'|'talk';
export type ChatItem={id:number;user_id:number;author:string;text:string;channel:ChatChannel;created_at:string;feedback_id:number|null;ticket:string;avatar:number};
export type ChatGroup={key:string;channel:ChatChannel;place:string;title:string;text:string;time:string;author:string;initials:string;avatar:string;bot:boolean;urgent:boolean;count:number;ids:number[];last:number;ticket:number|null};

/** Junta as mensagens novas em cartões: um por pessoa na Conversa e um por chamado, do mais antigo ao mais novo. */
export function chatGroups(items:ChatItem[]):ChatGroup[]{
 const groups=new Map<string,ChatItem[]>();
 for(const item of items){
  const key=item.feedback_id?'chamado-'+item.feedback_id:item.channel+'-'+item.user_id;
  groups.set(key,[...(groups.get(key)||[]),item]);
 }
 return [...groups].map(([key,list])=>{
  const item=list[list.length-1],bot=item.user_id===0;
  // Do aviso automático interessa a primeira linha; o resto está no chat.
  const text=bot?item.text.split('\n')[0]:item.text.replace(/^#\d+\s+/,'').replace(/\s*\n\s*/g,' ');
  return {key,channel:item.channel,place:item.channel==='talk'?'Conversa':item.feedback_id?'Chamado nº '+item.feedback_id:'Chamados',
   title:item.feedback_id&&item.ticket?(bot?item.ticket:item.author+' · '+item.ticket):item.author,text,time:item.created_at.slice(11,16),author:item.author,
   initials:item.author.split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0]).join('').toUpperCase()||'?',
   avatar:item.avatar?`/api/avatars/${item.user_id}?v=${item.avatar}`:'',bot,urgent:list.some(entry=>entry.user_id===0&&/\burgente\b/i.test(entry.text)),
   count:list.length,ids:list.map(entry=>entry.id),last:item.id,ticket:item.feedback_id};
 }).sort((a,b)=>a.last-b.last);
}
