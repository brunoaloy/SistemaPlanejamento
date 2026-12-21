import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {MessageSquarePlus, RefreshCw, X} from 'lucide-react';
import './feedback.css';

const statuses = {open:'Aberto', in_progress:'Em andamento', resolved:'Resolvido'};
type Status = keyof typeof statuses;
type Feedback = {
  id:number; author:string; module:string; kind:'problem'|'improvement';
  title:string; description:string; status:Status; created_at:string; assigned_to?:string; resolution?:string; updated_at?:string;
};

async function request<T>(url:string, method='GET', body?:object):Promise<T> {
  const response = await fetch(url, body ? {
    method, headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
  } : {method});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Não foi possível concluir a solicitação.');
  return data;
}

export function FeedbackButton({module}: {module:string}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind,setKind] = useState('problem');
  const [title,setTitle] = useState('');
  const [description,setDescription] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [sent,setSent] = useState(false);

  function close() {
    if (busy || ((title.trim() || description.trim()) && !window.confirm('Descartar o relato?'))) return;
    dialog.current?.close();
    setTitle('');
    setDescription('');
    setKind('problem');
    setError('');
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await request('/api/feedback','POST',{kind,title,description,module});
      dialog.current?.close();
      setTitle('');
      setDescription('');
      setKind('problem');
      setSent(true);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className="primary feedback-trigger" onClick={()=>{
      setSent(false);
      dialog.current?.showModal();
    }}><MessageSquarePlus size={16} aria-hidden="true"/> Relatar problema ou melhoria</button>
    <span className="feedback-confirmation" role="status">{sent?'Relato enviado aos administradores.':''}</span>
    <dialog ref={dialog} className="feedback-dialog" aria-labelledby="feedback-title"
      onCancel={event=>{event.preventDefault();close();}}>
      <form onSubmit={submit}>
        <div className="feedback-dialog-heading">
          <div>
            <h2 id="feedback-title">Relatar problema ou melhoria</h2>
            <p className="feedback-meta">Página atual · {module}</p>
          </div>
          <button type="button" className="feedback-close" aria-label="Fechar relato" onClick={close} disabled={busy}><X size={18}/></button>
        </div>
        <fieldset className="feedback-kinds" disabled={busy}>
          <legend>Tipo de relato</legend>
          <label><input type="radio" name="feedback-kind" checked={kind==='problem'} onChange={()=>setKind('problem')}/> Problema</label>
          <label><input type="radio" name="feedback-kind" checked={kind==='improvement'} onChange={()=>setKind('improvement')}/> Sugestão de melhoria</label>
        </fieldset>
        <label>Título<input value={title} onChange={event=>setTitle(event.target.value)} required maxLength={120} disabled={busy}/></label>
        <label>Descrição<textarea value={description} onChange={event=>setDescription(event.target.value)}
          aria-describedby="feedback-description-help" required maxLength={4000} rows={5} disabled={busy}/>
          <small id="feedback-description-help" className="feedback-meta">{kind==='problem'
            ?'Conte o que aconteceu e em que etapa.'
            :'Descreva a mudança e como ela ajudaria no trabalho.'}</small>
        </label>
        {error&&<p className="feedback-error" role="alert">{error}</p>}
        <div className="feedback-actions">
          <button type="button" onClick={close} disabled={busy}>Cancelar</button>
          <button className="primary" disabled={busy||!title.trim()||!description.trim()}>{busy?'Enviando…':'Enviar relato'}</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function FeedbackAdmin({pendingCount,onChanged}:{pendingCount:number;onChanged:()=>void}) {
  const [items,setItems] = useState<Feedback[]>([]);
  const [next,setNext] = useState<number|null>(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState<number|null>(null);
  const [tab,setTab] = useState<'waiting'|'pending'|'resolved'>('waiting');
  // Aguardando: ninguém assumiu. Pendentes: já tem responsável, falta resolver. Resolvidos: concluídos.
  const tabOf = (item:Feedback) => item.status==='resolved'?'resolved':item.assigned_to?'pending':'waiting';
  const shown = items.filter(item=>tabOf(item)===tab);

  async function load(before?:number) {
    setLoading(true);
    setError('');
    try {
      const result = await request<{items:Feedback[];next:number|null}>(`/api/feedback${before?'?before='+before:''}`);
      setItems(previous=>before?[...previous,...result.items]:result.items);
      setNext(result.next);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }
  useEffect(()=>{void load();},[]);

  async function update(id:number,status:Status,details?:{claim?:boolean;resolution?:string}) {
    setSaving(id);
    setError('');
    try {
      await request('/api/feedback/'+id,'PUT',{status,...details});
      onChanged();
      await load();
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSaving(null);
    }
  }

  return <section className="panel feedback-list">
    <div className="feedback-list-tools"><div className="feedback-pending-count" role="status"><b>{pendingCount}</b> {pendingCount===1?'relato pendente':'relatos pendentes'}</div><button type="button" onClick={()=>void load()} disabled={loading||saving!==null}><RefreshCw size={15} aria-hidden="true"/> Atualizar relatos</button></div>
    {error&&<p role="alert">{error}</p>}
    {loading&&<p role="status">Carregando relatos…</p>}
    <div className="feedback-tabs" role="tablist">{([['waiting','Aguardando'],['pending','Pendentes'],['resolved','Resolvidos']] as const).map(([value,label])=><button key={value} type="button" role="tab" aria-selected={tab===value} className={tab===value?'active':''} onClick={()=>setTab(value)}>{label} <small>{items.filter(item=>tabOf(item)===value).length}</small></button>)}</div>
    {!loading&&!error&&!shown.length&&<p>{tab==='waiting'?'Nenhum relato aguardando responsável.':tab==='pending'?'Nenhum relato pendente.':'Nenhum relato resolvido.'}</p>}
    {shown.map(item=><article key={item.id} className="feedback-item" data-status={item.status}>
      <div className="feedback-item-heading">
        <div><small className="feedback-meta">{item.kind==='problem'?'Problema':'Sugestão de melhoria'} · Nº {item.id}</small><h2>{item.title}</h2></div>
        <label>Status<select value={item.status} disabled={saving!==null||loading}
          onChange={event=>void update(item.id,event.target.value as Status)}>
          {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>
      <small className="feedback-meta">{item.author} · {item.module} · {new Date(item.created_at).toLocaleString('pt-BR')}</small>
      <p>{item.description}</p>
      <p className="feedback-meta">Responsável: {item.assigned_to||'Aguardando atribuição'}</p>
      {item.resolution&&<p>Resposta: {item.resolution}</p>}
      <div className="user-actions">
        <button disabled={saving!==null} onClick={()=>void update(item.id,item.status==='open'?'in_progress':item.status,{claim:true})}>Assumir relato</button>
        <button disabled={saving!==null} onClick={()=>{const resolution=window.prompt('Resposta ao autor',item.resolution||'');if(resolution!==null)void update(item.id,item.status,{resolution})}}>Responder</button>
      </div>
    </article>)}
    {next!==null&&<button type="button" onClick={()=>void load(next)} disabled={loading||saving!==null}>Carregar mais</button>}
  </section>;
}


export function MyFeedback(){
  const [items,setItems]=useState<Feedback[]>([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    request<{items:Feedback[]}>('/api/feedback/mine').then(result=>setItems(result.items)).catch(error=>setError(error.message)).finally(()=>setLoading(false));
  },[]);
  return <section className="panel feedback-list"><h2>Meus relatos</h2>
    {error&&<p role="alert">{error}</p>}{loading&&<p>Carregando…</p>}
    {!loading&&!error&&!items.length&&<p>Nenhum relato vinculado à sua conta.</p>}
    {items.map(item=><article key={item.id} className="feedback-item"><div className="feedback-item-heading"><h2>{item.title}</h2><b>{statuses[item.status]}</b></div>
      <small>{item.module} · {new Date(item.created_at).toLocaleString('pt-BR')}</small><p>{item.description}</p>
      <p>Responsável: {item.assigned_to||'Aguardando atribuição'}</p>{item.resolution&&<p>Resposta: {item.resolution}</p>}
    </article>)}
  </section>;
}
