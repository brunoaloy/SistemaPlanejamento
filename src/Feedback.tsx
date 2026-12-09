import {useEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import {MessageSquarePlus} from 'lucide-react';
import './feedback.css';

const statuses = {open:'Aberto', in_progress:'Em andamento', resolved:'Resolvido'};
type Status = keyof typeof statuses;
type Feedback = {
  id:number; author:string; module:string; kind:'problem'|'improvement';
  title:string; description:string; status:Status; created_at:string;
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
        <h2 id="feedback-title">Relatar problema ou melhoria</h2>
        <p>Página atual: {module}</p>
        <label>Tipo<select value={kind} onChange={event=>setKind(event.target.value)}>
          <option value="problem">Problema</option><option value="improvement">Sugestão de melhoria</option>
        </select></label>
        <label>Título<input value={title} onChange={event=>setTitle(event.target.value)} required maxLength={120}/></label>
        <label>Descrição<textarea value={description} onChange={event=>setDescription(event.target.value)}
          required maxLength={4000} rows={5}/></label>
        {error&&<p role="alert">{error}</p>}
        <div className="feedback-actions">
          <button type="button" onClick={close} disabled={busy}>Cancelar</button>
          <button className="primary" disabled={busy||!title.trim()||!description.trim()}>{busy?'Enviando…':'Enviar relato'}</button>
        </div>
      </form>
    </dialog>
  </>;
}

export function FeedbackAdmin() {
  const [items,setItems] = useState<Feedback[]>([]);
  const [next,setNext] = useState<number|null>(null);
  const [error,setError] = useState('');
  const [loading,setLoading] = useState(true);
  const [saving,setSaving] = useState<number|null>(null);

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

  async function update(id:number,status:Status) {
    setSaving(id);
    setError('');
    try {
      await request('/api/feedback/'+id,'PUT',{status});
      setItems(previous=>previous.map(item=>item.id===id?{...item,status}:item));
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setSaving(null);
    }
  }

  return <section className="panel feedback-list">
    <button type="button" onClick={()=>void load()} disabled={loading||saving!==null}>Atualizar relatos</button>
    {error&&<p role="alert">{error}</p>}
    {loading&&<p role="status">Carregando relatos…</p>}
    {!loading&&!error&&!items.length&&<p>Nenhum relato recebido.</p>}
    {items.map(item=><article key={item.id} className="feedback-item">
      <div className="feedback-item-heading">
        <div><small>{item.kind==='problem'?'Problema':'Sugestão de melhoria'} · Nº {item.id}</small><h2>{item.title}</h2></div>
        <label>Status<select value={item.status} disabled={saving!==null||loading}
          onChange={event=>void update(item.id,event.target.value as Status)}>
          {Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select></label>
      </div>
      <small>{item.author} · {item.module} · {new Date(item.created_at).toLocaleString('pt-BR')}</small>
      <p>{item.description}</p>
    </article>)}
    {next!==null&&<button type="button" onClick={()=>void load(next)} disabled={loading||saving!==null}>Carregar mais</button>}
  </section>;
}

