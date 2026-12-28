import {CheckCircle2,CircleX,RotateCcw} from 'lucide-react';
import {RETURN_REASONS} from '../teamKinds';
type Props={status:string;reason:string;observation:string;onStatus:(value:string)=>void;onReason:(value:string)=>void;onObservation:(value:string)=>void};
const CHOICES=[['Executado',CheckCircle2],['Não executado',CircleX],['Reprogramar',RotateCcw]] as const;
/** Retorno de campo com botões grandes, para usar com uma mão. */
export default function QuickReturn({status,reason,observation,onStatus,onReason,onObservation}:Props){
 return <div className="quick-return">
  <div className="quick-status" role="group" aria-label="Status do retorno">{CHOICES.map(([name,Icon])=><button key={name} type="button" data-status={name} aria-pressed={status===name} onClick={()=>onStatus(name)}><Icon size={24} aria-hidden="true"/>{name}</button>)}</div>
  {status!==''&&status!=='Executado'&&<div className="quick-reasons"><h3>Motivo{status==='Não executado'&&' (obrigatório)'}</h3>
   <div role="group" aria-label="Motivo">{RETURN_REASONS.map(name=><button key={name} type="button" aria-pressed={reason===name} onClick={()=>onReason(reason===name?'':name)}>{name}</button>)}</div>
   <label>Outro motivo<input value={RETURN_REASONS.includes(reason)?'':reason} onChange={event=>onReason(event.target.value)} placeholder="Escreva, se não estiver na lista"/></label></div>}
  <label>Observação<textarea rows={3} value={observation} onChange={event=>onObservation(event.target.value)} placeholder="Opcional"/></label>
 </div>;
}
