import {useEffect,useRef,useState} from 'react';
import {CircleCheck,CloudOff,RefreshCw,TriangleAlert} from 'lucide-react';

declare const __APP_VERSION__:string;
type VersionInfo={version:string;restart_in:number|null};
const POLL=15000,RETRY=2000,IDLE=8000;
const RETURNED='planejamento.voltou';
const RELOADED='planejamento.atualizada-para',SCREEN='planejamento.tela',SCREEN_LIFE=10*60000;
const OFFLINE_EVENT='planejamento:sem-conexao',OUTDATED_EVENT='vite:preloadError';
// Telas com conferências montadas por cliques, que uma recarga jogaria fora.
const PROTECTED=new Set(['Atualizar sistema','Planejamento inteligente']);
const DIALOG='.overlay,dialog[open],[role="dialog"]';
// Mexer em filtro ou busca não é trabalho a perder.
const FILTERS='.search,.focus-list,.svc-table,.svc-filters,.svc-head,.cal-bar,.toolbar,.filterbar,.unavail-filters,.extra-filters,.intelligence-controls,.pending-filters,.activity-filters,.chat-returns-tools,.map-filters,.appearance-control,.overview-week-controls,.pending-pagination,.capacity-control,.calendar-legend';

const SAVED_EVENT='planejamento:salvou';
// Consultas e sinais que usam POST, mas não gravam o que a pessoa digitou.
const NOT_A_SAVE=/preview|selection|presence|assistant|restart-notice|\/read$|\/auth\/|tutorial|chat/;

const nativeFetch=window.fetch.bind(window);
// Sem conexão, os lançamentos mostram uma mensagem clara e a faixa do topo aparece na hora.
window.fetch=async(input,init)=>{
 try{
  const response=await nativeFetch(input,init);
  if(response.ok&&init?.method&&init.method!=='GET'&&!NOT_A_SAVE.test(String(input)))window.dispatchEvent(new Event(SAVED_EVENT));
  return response;
 }
 catch(error){
  if(!(error instanceof TypeError))throw error;
  window.dispatchEvent(new Event(OFFLINE_EVENT));
  throw Error('Sem conexão com o servidor. O que você digitou continua na tela; tente salvar de novo em instantes.');
 }
};

// Tela e filtros guardados ao recarregar, para a pessoa voltar ao mesmo lugar.
export type SavedScreen={user:number;section:string;search:string;team:string[];date:string[];status:string[];origin:string[];week:string;anchor:string};
export function savedScreen():Partial<SavedScreen>{
 try{
  const saved=JSON.parse(sessionStorage.getItem(SCREEN)||'null');
  return saved&&Date.now()-saved.at<SCREEN_LIFE&&typeof saved.section==='string'?saved:{};
 }catch{return {}}
}
export function saveScreen(screen:SavedScreen|null){
 try{if(screen)sessionStorage.setItem(SCREEN,JSON.stringify({...screen,at:Date.now()}));else sessionStorage.removeItem(SCREEN)}catch{/* armazenamento indisponível */}
}
let reloading=false;
export const isUpdating=()=>reloading;

// Camada mais alta do navegador: o aviso aparece por cima de qualquer janela aberta.
const onTop=(card:HTMLElement|null)=>{if(card&&'showPopover' in card&&!card.hasAttribute('popover')){card.setAttribute('popover','manual');card.showPopover()}};

const clock=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;

// Mantém a página na versão que está no servidor, sem recarregar por cima de um lançamento.
export default function UpdateWatcher({section,busy,onBack}:{section:string;busy:boolean;onBack:()=>void}){
 const [target,setTarget]=useState('');
 const [offlineSince,setOfflineSince]=useState<number|null>(null);
 const [restartAt,setRestartAt]=useState<number|null>(null);
 const [now,setNow]=useState(Date.now);
 const [closed,setClosed]=useState('');
 const [back,setBack]=useState(()=>{try{return sessionStorage.getItem(RETURNED)===__APP_VERSION__}catch{return false}});
 const dialogEdited=useRef(false);
 const touched=useRef(false);
 const lastAction=useRef(Date.now());
 const live=useRef({section,busy,onBack,target,offline:false});
 live.current={section,busy,onBack,target,offline:offlineSince!==null};
 useEffect(()=>{touched.current=false},[section]);

 // Janela aberta sem nada alterado reabre depois da atualização; só o que foi digitado precisa ser salvo.
 function unsaved(){
  const {section,busy}=live.current;
  const dialog=!!document.querySelector(DIALOG);
  if(!dialog)dialogEdited.current=false;
  return busy||touched.current||dialogEdited.current||PROTECTED.has(section)
   ||[...document.querySelectorAll('textarea')].some(field=>!field.readOnly&&field.value.trim());
 }
 function working(){return unsaved()||!!document.fullscreenElement||!!document.querySelector(DIALOG)}
 function update(){if(!unsaved()||window.confirm('O que ainda não foi salvo nesta página será perdido. Atualizar agora?'))reload(target)}
 function reload(version:string){
  try{sessionStorage.setItem(RELOADED,version);sessionStorage.setItem(RETURNED,version)}catch{/* segue sem a trava */}
  reloading=true;window.location.reload();
 }

 useEffect(()=>{
  const act=()=>{lastAction.current=Date.now()};
  const edit=(event:Event)=>{
   const field=event.target as HTMLElement;
   if(!field.closest)return;
   if(field.closest(DIALOG)){dialogEdited.current=true;return}
   if(field.tagName==='TEXTAREA'||field.closest(FILTERS))return;
   touched.current=true;
  };
  const actions=['pointerdown','keydown','wheel'] as const;
  actions.forEach(name=>window.addEventListener(name,act,{passive:true,capture:true}));
  const saved=()=>{touched.current=false;dialogEdited.current=false};
  window.addEventListener(SAVED_EVENT,saved);
  document.addEventListener('input',edit,true);document.addEventListener('change',edit,true);
  return ()=>{window.removeEventListener(SAVED_EVENT,saved);actions.forEach(name=>window.removeEventListener(name,act,true));document.removeEventListener('input',edit,true);document.removeEventListener('change',edit,true)};
 },[]);

 useEffect(()=>{
  let stopped=false,running=false,failures=0,timer:number|undefined;
  async function check(){
   if(running||stopped)return;
   running=true;window.clearTimeout(timer);
   try{
    const response=await nativeFetch('/api/version',{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error();
    const info=await response.json() as VersionInfo;
    if(stopped)return;
    if(live.current.offline)live.current.onBack();
    failures=0;setOfflineSince(null);
    setRestartAt(info.restart_in===null?null:Date.now()+info.restart_in*1000);
    // Versões são datas ISO; servidor ainda na versão anterior não é novidade.
    setTarget(info.version>__APP_VERSION__?info.version:'');
   }catch{
    // Uma falha isolada não mostra nada; a segunda seguida mostra a faixa.
    if(!stopped&&++failures>1)setOfflineSince(previous=>previous??Date.now());
   }finally{running=false;if(!stopped)timer=window.setTimeout(()=>void check(),failures?RETRY:POLL)}
  }
  const wake=()=>{if(document.visibilityState==='visible')void check()};
  const lost=()=>void check();
  void check();
  document.addEventListener('visibilitychange',wake);window.addEventListener(OFFLINE_EVENT,lost);window.addEventListener(OUTDATED_EVENT,lost);
  return ()=>{stopped=true;window.clearTimeout(timer);document.removeEventListener('visibilitychange',wake);window.removeEventListener(OFFLINE_EVENT,lost);window.removeEventListener(OUTDATED_EVENT,lost)};
 },[]);

 // Recarrega quando ninguém está usando a página; uma vez só por versão.
 useEffect(()=>{
  if(!target)return;
  const timer=window.setInterval(()=>{
   if(live.current.offline||working())return;
   if(!document.hidden&&Date.now()-lastAction.current<IDLE)return;
   let done='';try{done=sessionStorage.getItem(RELOADED)||''}catch{/* sem trava */}
   if(done!==target)reload(target);
  },3000);
  return ()=>window.clearInterval(timer);
 },[target]);
 useEffect(()=>{
  if(restartAt===null&&offlineSince===null&&!target)return;
  setNow(Date.now());const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return ()=>window.clearInterval(timer);
 },[restartAt,offlineSince,target]);
 useEffect(()=>{
  if(!back)return;
  const timer=window.setTimeout(()=>{setBack(false);try{sessionStorage.removeItem(RETURNED)}catch{/* sem armazenamento */}},6000);
  return ()=>window.clearTimeout(timer);
 },[back]);
 useEffect(()=>{if(restartAt===null&&!target)setClosed('')},[restartAt,target]);

 if(section==='Apresentação')return null;
 if(offlineSince!==null)return <div className="system-bar" data-tone="offline" role="status"><CloudOff size={17}/><span>{now-offlineSince<60000?'Atualizando o sistema, só um instante. Não feche a página.':'Sem conexão com o servidor. A página volta sozinha quando ele responder.'}</span></div>;
 const left=restartAt===null?0:Math.max(0,Math.ceil((restartAt-now)/1000));
 const pending=(restartAt!==null||!!target)&&unsaved();
 // Quem fechou o aviso com algo por salvar é lembrado de novo nos últimos 20 segundos.
 const phase=restartAt!==null?(left<=20&&pending?'last':'soon'):target?'ready':'';
 if(restartAt!==null&&closed!==phase)return <section ref={onTop} className="update-card" data-tone="warning" aria-labelledby="update-title">
  <h2 id="update-title" role="status"><TriangleAlert size={19}/> {left?'O sistema vai atualizar':'O sistema está atualizando'}</h2>
  {left>0&&<b className="update-clock" aria-label={'Faltam '+clock(left)}>{clock(left)}</b>}
  <p>{pending?'Salve agora o que você está fazendo.':'Se for lançar algo, salve antes de o tempo acabar.'} Depois da atualização, você volta exatamente onde parou.</p>
  <p className="update-state" data-pending={pending||undefined}>{pending?<TriangleAlert size={15}/>:<CircleCheck size={15}/>}{pending?'Há algo não salvo nesta tela.':'Nada por salvar nesta tela.'}</p>
  <div><button type="button" onClick={()=>setClosed(phase)}>Entendi</button></div>
 </section>;
 if(restartAt!==null)return <div className="system-bar" data-tone="warning" role="status"><TriangleAlert size={17}/><span>{left?<>O sistema vai atualizar em <b>{clock(left)}</b>. {pending?'Salve o que estiver fazendo.':'Pode deixar a página aberta.'}</>:'O sistema está atualizando. A página volta sozinha.'}</span></div>;
 if(target&&pending&&closed!==phase)return <section ref={onTop} className="update-card" aria-labelledby="update-title">
  <h2 id="update-title" role="status"><RefreshCw size={19}/> O sistema foi atualizado</h2>
  <p>O que você digitou continua na tela. Salve e clique em "Já salvei, atualizar": a página volta exatamente onde você parou.</p>
  <p className="update-state" data-pending><TriangleAlert size={15}/>Há algo não salvo nesta tela.</p>
  <div><button type="button" className="primary" onClick={update}>Já salvei, atualizar</button><button type="button" onClick={()=>setClosed(phase)}>Depois</button></div>
 </section>;
 if(target)return <div className="system-bar" role="status"><RefreshCw size={17}/><span>{pending?'Nova versão disponível. Salve o que estiver fazendo e atualize.':'Nova versão disponível. A página se atualiza sozinha e volta onde você está.'}</span>
  <button type="button" onClick={update}>Atualizar agora</button></div>;
 if(back)return <div className="system-bar" data-tone="ok" role="status"><CircleCheck size={17}/><span>Sistema atualizado. Você voltou para onde estava.</span></div>;
 return null;
}
