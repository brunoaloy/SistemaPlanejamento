import {useEffect,useState} from 'react';
import {Bot,MessageSquareWarning} from 'lucide-react';

type Entry={id:number;step:string;feedback_id:number|null;feedback_title:string|null;text:string;commit_id:string;created_at:string;note:string};
type Data={enabled:boolean;changed_at:string;entries:Entry[];open_tickets:number};
const STEPS:Record<string,[string,string]>={inicio:['Começou',''],analise:['Análise',''],aguardando:['Esperando sua aprovação','warning'],fazendo:['Fazendo a mudança','info'],testes:['Testes','info'],publicado:['Publicado','done'],erro:['Erro','danger'],fim:['Terminou','']};
const when=(value:string)=>new Date(value).toLocaleString('pt-BR',{dateStyle:'short',timeStyle:'short'});

// Acompanhamento do assistente de chamados. Só o administrador principal abre; o servidor confere de novo.
export default function Assistant(){
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[noting,setNoting]=useState(0),[note,setNote]=useState('');
 async function call(body?:object){
  const response=await fetch('/api/assistant',body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:undefined);
  const result=await response.json();if(!response.ok)throw Error(result.error||'Não foi possível consultar o assistente.');
  setData(result);setError('');
 }
 useEffect(()=>{
  const load=()=>void call().catch(failure=>setError(failure instanceof Error?failure.message:'Não foi possível consultar o assistente.'));
  load();const timer=window.setInterval(load,10000);return ()=>window.clearInterval(timer);
 },[]);
 // Um clique duplo ligaria de novo o que acabou de ser desligado: o botão fica travado por um instante.
 async function toggle(enabled:boolean){
  if(busy)return;
  await send({enabled});setBusy(true);window.setTimeout(()=>setBusy(false),1200);
 }
 async function send(body:object){
  setBusy(true);
  try{await call(body);setNoting(0);setNote('')}catch(failure){setError(failure instanceof Error?failure.message:'Não foi possível salvar.')}finally{setBusy(false)}
 }
 const last=data?.entries[0],waiting=last?.step==='aguardando';
 return <section className="panel assistant">
  {error&&<p role="alert" className="warning">{error}</p>}
  {data&&<><div className="assistant-head"><span className="assistant-icon" data-on={data.enabled} aria-hidden="true"><Bot size={26}/></span>
    <div><h2>{data.enabled?'Assistente ligado':'Assistente desligado'}</h2><p>{data.enabled?'Analisa os chamados nos dias úteis, por volta das 7h40, e só muda o sistema com a sua aprovação.':'Não analisa nem muda nada até você ligar de novo.'}{data.changed_at&&` Alterado em ${when(data.changed_at)}.`}</p></div>
    <button type="button" role="switch" aria-checked={data.enabled} aria-label="Ligar ou desligar o assistente" className="assistant-switch" disabled={busy} onClick={event=>{if(event.detail<2)void toggle(!data.enabled)}}><i/></button></div>
   {waiting&&data.enabled&&<p className="assistant-waiting" role="status"><b>Ele está esperando a sua aprovação.</b> Responda na conversa dele, no aplicativo do Claude.</p>}
   <p className="muted">{data.open_tickets===1?'1 chamado aberto':`${data.open_tickets} chamados abertos`} em Relatos. Desligar vale a partir do próximo passo dele; para parar na hora, interrompa a conversa no Claude.</p>
   <h3>O que ele fez</h3>
   {!data.entries.length&&<p>Nenhum registro ainda.</p>}
   <ol className="assistant-log">{data.entries.map(entry=><li key={entry.id} data-tone={STEPS[entry.step]?.[1]||undefined}>
     <time dateTime={entry.created_at}>{when(entry.created_at)}</time>
     <div><b>{STEPS[entry.step]?.[0]||entry.step}</b>{entry.feedback_id&&<span className="assistant-ticket">Chamado {entry.feedback_id}{entry.feedback_title&&`: ${entry.feedback_title}`}</span>}
      <p>{entry.text}</p>{entry.commit_id&&<small>Versão {entry.commit_id}</small>}
      {entry.note&&noting!==entry.id&&<p className="assistant-note"><b>Sua observação:</b> {entry.note}</p>}
      {noting===entry.id?<form onSubmit={event=>{event.preventDefault();void send({entry:entry.id,note})}}><textarea autoFocus rows={2} maxLength={1000} value={note} aria-label="O que está errado" placeholder="O que está errado ou o que ele deve fazer diferente?" onChange={event=>setNote(event.target.value)}/><button className="primary" disabled={busy}>Salvar</button><button type="button" onClick={()=>setNoting(0)}>Cancelar</button></form>
       :<button type="button" className="assistant-flag" onClick={()=>{setNoting(entry.id);setNote(entry.note)}}><MessageSquareWarning size={14}/> {entry.note?'Editar observação':'Apontar erro'}</button>}</div></li>)}</ol></>}
 </section>;
}
