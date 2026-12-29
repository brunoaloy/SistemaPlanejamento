import {useEffect,useRef} from 'react';
import { useKept } from './shared/keep';
import {PoleLink,usePoints} from './mobile/PoleLink';
import {useMobile} from './mobile/useMobile';
import {ArrowLeft, ClipboardCheck, History, Pencil, Trash2, Zap} from 'lucide-react';
import type {Program} from './planning/models';
import FieldReturn from './planning/FieldReturn';
import Landscape from './Landscape';
import {br} from './calendarDates';

const price = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const ups = new Intl.NumberFormat('pt-BR',{maximumFractionDigits:4});
type Props = {
  rows:Program[];
  selected:Set<number>;
  allSelected:boolean;
  busy:boolean;
  showValues:boolean;
  canPlan:boolean;
  canReturn:boolean;
  ownsTeam:(team:string)=>boolean;
  onSelect:(id:number,checked:boolean)=>void;
  onSelectAll:(checked:boolean)=>void;
  onDetails:(p:Program)=>void;
  onEdit:(p:Program)=>void;
  onReturn:(p:Program)=>void;
  onRemove:(p:Program)=>void;
  onHistory:(order:string)=>void;
};

function status(p:Program){
  return p.status || (p.scheduled_date ? 'Programado' : 'A programar');
}

function orderPrice(p:Program){
  const entry=p.service_price;
  if(!entry)return '—';
  if(entry.program_cents!=null)return price.format(entry.program_cents/100);
  return price.format(Number(entry.amount)) + ' / ' + (/METRO/i.test(entry.unit)?'m':entry.unit||'unidade');
}

export default function ServiceFocus(props:Props){
  const {rows,selected,busy,showValues}=props;
  const [pick,setPick]=useKept<number|null>('foco.ordem',null);
  const [inspect,setInspect]=useKept('foco.detalhe',false);
  const mobile=useMobile(),listScroll=useRef(0);
  // No celular o detalhe ocupa o lugar da lista: abre no começo e volta ao mesmo ponto.
  useEffect(()=>{if(mobile&&inspect)document.getElementById('focus-order')?.scrollIntoView({block:'start'})},[mobile,inspect]);
  const p=rows.find(row=>row.id===pick) ?? rows[0];
  const points=usePoints(p?[p.id]:[],mobile&&inspect);
  if(!p)return null;
  const editable=props.canPlan&&(!p.team_code||props.ownsTeam(p.team_code));
  const returnable=props.canReturn&&props.ownsTeam(p.team_code);
  const data=p.lookup;
  return <div className="order-focus" data-inspect={inspect}>
    <div className="focus-list" role="group" aria-label="Ordens da página">
      <label className="focus-all">
        <input type="checkbox" checked={props.allSelected} onChange={e=>props.onSelectAll(e.target.checked)}/>
        Selecionar todos os serviços filtrados
      </label>
      {rows.map(row=><div key={row.id} className="focus-row" data-current={p.id===row.id}>
        <input type="checkbox" aria-label={'Selecionar ordem '+row.execution_order}
          checked={selected.has(row.id)} onChange={e=>props.onSelect(row.id,e.target.checked)}/>
        <button type="button" aria-pressed={p.id===row.id} aria-controls="focus-order"
          onClick={()=>{listScroll.current=window.scrollY;setPick(row.id);setInspect(true)}}>
          <span><b>{row.lookup?.descricao||'Sem descrição'}</b>
            <small>OS {row.execution_order} · {row.team_code||'Sem equipe'} · {row.scheduled_date?br(row.scheduled_date):'Sem data'}</small>
            <FieldReturn program={row} compact/>
          </span>
          <span className="focus-end">
            <span className="svc-status" data-status={status(row)}>{status(row)}</span>
            {row.lookup?.qtd_ups!=null&&<small>{ups.format(Number(row.lookup.qtd_ups))} UPS</small>}
            {showValues&&row.service_price&&<small>{orderPrice(row)}</small>}
          </span>
        </button>
      </div>)}
    </div>
    <aside id="focus-order" className="focus-order" aria-label="Detalhes da ordem">
      <button type="button" className="focus-back" onClick={()=>{setInspect(false);if(mobile)requestAnimationFrame(()=>window.scrollTo(0,listScroll.current))}}><ArrowLeft size={15}/> Voltar à lista</button>
      <div className="focus-title">
        <Landscape/>
        <span>OS {p.execution_order}</span>
        <h2>{data?.descricao||'Sem descrição'}</h2>
      </div>
      <div className="focus-content">
        <div className="focus-tags">
          <span className="svc-status" data-status={status(p)}>{status(p)}</span>
          {p.shutdown_mode==='with_shutdown'&&<span className="focus-shutdown"><Zap size={14}/> Desligamento</span>}
        </div>
        <dl>
          <div><dt>Equipe</dt><dd>{p.team_code||'Sem equipe'}</dd></div>
          <div><dt>Data</dt><dd>{p.scheduled_date?br(p.scheduled_date):'Sem data'}</dd></div>
          {data?.municipio&&<div><dt>Município</dt><dd>{data.municipio}</dd></div>}
          <div><dt>Alimentador</dt><dd>{data?.al||'—'}</dd></div>
          <div><dt>Componente</dt><dd>{data?.comp||'—'}</dd></div>
          <div><dt>SI</dt><dd>{p.authorization||'—'}</dd></div>
          <div><dt>UPS</dt><dd>{data?.qtd_ups==null?'—':ups.format(Number(data.qtd_ups))}</dd></div>
          {showValues&&<div><dt>{p.service_price?.program_cents==null?'Preço unitário':'Valor da ordem'}</dt><dd>{orderPrice(p)}</dd></div>}
        </dl>
        <FieldReturn program={p}/>
        {returnable&&<button type="button" className="primary focus-return" disabled={busy} onClick={()=>props.onReturn(p)}>
          <ClipboardCheck size={16}/>{p.has_program_return||p.program_return_history?.length||p.status?'Corrigir retorno':'Registrar retorno'}
        </button>}
        {mobile&&<PoleLink point={points[p.id]} order={p.execution_order}/>}
        <div className="focus-actions">
          <button type="button" onClick={()=>props.onDetails(p)} disabled={busy}>Abrir ordem</button>
          <button type="button" onClick={()=>props.onHistory(p.execution_order)}><History size={14}/> Histórico</button>
          {editable&&<button type="button" onClick={()=>props.onEdit(p)} disabled={busy}><Pencil size={14}/> Editar</button>}
          {editable&&p.scheduled_date&&!p.status&&<button type="button" className="danger" disabled={busy} onClick={()=>props.onRemove(p)}><Trash2 size={14}/> Remover programação</button>}
        </div>
      </div>
    </aside>
  </div>;
}
