import {useEffect,useRef,useState} from 'react';
import {CloudOff,RefreshCw,TriangleAlert} from 'lucide-react';

declare const __APP_VERSION__:string;
type VersionInfo={version:string;restart_in:number|null};
const POLL=15000,RETRY=2000,IDLE=30000;
const RELOADED='planejamento.atualizada-para',SCREEN='planejamento.tela',SCREEN_LIFE=10*60000;
const OFFLINE_EVENT='planejamento:sem-conexao',OUTDATED_EVENT='vite:preloadError';
// Telas com conferências montadas por cliques, que uma recarga jogaria fora.
const PROTECTED=new Set(['Atualizar sistema','Planejamento inteligente']);
// Mexer em filtro ou busca não é trabalho a perder.
const FILTERS='.search,.svc-filters,.svc-head,.cal-bar,.toolbar,.filterbar,.pending-filters,.activity-filters,.chat-returns-tools,.map-filters,.appearance-control,.overview-week-controls,.pending-pagination,.capacity-control,.calendar-legend';

const nativeFetch=window.fetch.bind(window);
// Sem conexão, os lançamentos mostram uma mensagem clara e a faixa do topo aparece na hora.
window.fetch=async(input,init)=>{
 try{return await nativeFetch(input,init)}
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

const clock=(seconds:number)=>`${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;

// Mantém a página na versão que está no servidor, sem recarregar por cima de um lançamento.
export default function UpdateWatcher({section,busy,onBack}:{section:string;busy:boolean;onBack:()=>void}){
 const [target,setTarget]=useState('');
 const [offlineSince,setOfflineSince]=useState<number|null>(null);
 const [restartAt,setRestartAt]=useState<number|null>(null);
 const [now,setNow]=useState(Date.now);
 const touched=useRef(false);
 const lastAction=useRef(Date.now());
 const live=useRef({section,busy,onBack,target,offline:false});
 live.current={section,busy,onBack,target,offline:offlineSince!==null};
 useEffect(()=>{touched.current=false},[section]);

 function working(){
  const {section,busy}=live.current;
  return busy||touched.current||PROTECTED.has(section)||!!document.fullscreenElement
   ||!!document.querySelector('.overlay,dialog[open],[role="dialog"]')
   ||[...document.querySelectorAll('textarea')].some(field=>!field.readOnly&&field.value.trim());
 }
 function reload(version:string){
  try{sessionStorage.setItem(RELOADED,version)}catch{/* segue sem a trava */}
  reloading=true;window.location.reload();
 }

 useEffect(()=>{
  const act=()=>{lastAction.current=Date.now()};
  const edit=(event:Event)=>{
   const field=event.target as HTMLElement;
   if(!field.closest||field.tagName==='TEXTAREA'||field.closest('.overlay,dialog,[role="dialog"]')||field.closest(FILTERS))return;
   touched.current=true;
  };
  const actions=['pointerdown','keydown','wheel'] as const;
  actions.forEach(name=>window.addEventListener(name,act,{passive:true,capture:true}));
  document.addEventListener('input',edit,true);document.addEventListener('change',edit,true);
  return ()=>{actions.forEach(name=>window.removeEventListener(name,act,true));document.removeEventListener('input',edit,true);document.removeEventListener('change',edit,true)};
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
  if(restartAt===null&&offlineSince===null)return;
  setNow(Date.now());const timer=window.setInterval(()=>setNow(Date.now()),1000);
  return ()=>window.clearInterval(timer);
 },[restartAt,offlineSince]);

 if(section==='Apresentação')return null;
 if(offlineSince!==null)return <div className="system-bar" data-tone="offline" role="status"><CloudOff size={17}/><span>{now-offlineSince<60000?'Atualizando o sistema, só um instante. Não feche a página.':'Sem conexão com o servidor. A página volta sozinha quando ele responder.'}</span></div>;
 if(restartAt!==null){
  const left=Math.max(0,Math.ceil((restartAt-now)/1000));
  return <div className="system-bar" data-tone="warning" role="status"><TriangleAlert size={17}/><span>{left?<>O sistema vai reiniciar em <b>{clock(left)}</b>. Salve o que estiver fazendo.</>:'O sistema vai reiniciar agora. A página volta sozinha.'}</span></div>;
 }
 if(target)return <div className="system-bar" role="status"><RefreshCw size={17}/><span>Nova versão disponível. A página se atualiza sozinha quando você terminar.</span>
  <button type="button" onClick={()=>{if(!working()||window.confirm('O que ainda não foi salvo nesta página será perdido. Atualizar agora?'))reload(target)}}>Atualizar agora</button></div>;
 return null;
}
