const DEFAULT_SERVER = "http://192.168.45.152:8766";
const SIGA_ORIGIN = "https://equatorialenergia.fs.ocs.oraclecloud.com";
const MAX_QUEUE_BYTES = 80 * 1024 * 1024;
const MAX_QUEUE_ITEMS = 100;
// Segundo plano: mantém uma aba do SIGA aberta e a atualiza (F5 comum) quando a lista envelhece.
const REFRESH_MINUTES = 10;   // idade da lista para atualizar a aba, e intervalo mínimo entre atualizações
const REOPEN_MINUTES = 30;    // se a pessoa fechar a aba, espera este tempo para abrir outra
const MAX_TRIES = 3;          // atualizações sem chegar lista antes de parar e avisar
let flushing = null;
let storageUpdates = Promise.resolve();

async function settings() {
  const {server=DEFAULT_SERVER,key=""}=await chrome.storage.local.get(["server","key"]);
  const url=new URL(server);
  if (!["http://192.168.45.152:8766","http://localhost:8766"].includes(url.origin) || url.pathname!=="/" || url.username || url.password || url.search || url.hash) {
    throw new Error("Configure um endereço local autorizado do Sistema de Planejamento.");
  }
  if (!key) throw new Error("Informe a chave de integração.");
  return {base:url.origin,key};
}
async function call(path,body) {
  const {base,key}=await settings();
  const response=await fetch(base+path,{
    method:body===undefined?"GET":"POST",
    headers:{"Content-Type":"application/json","X-Integracao-Chave":key},
    body:body===undefined?undefined:JSON.stringify(body),
    signal:AbortSignal.timeout(20000),
    redirect:"error"
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok){const error=new Error(result.error||"HTTP "+response.status);error.status=response.status;throw error}
  return result;
}
function remember(patch) {
  const update=storageUpdates.then(async()=>{
    const {stats={}}=await chrome.storage.local.get("stats");
    const next=typeof patch==="function"?patch(stats):patch;
    await chrome.storage.local.set({stats:{...stats,...next}});
  });
  storageUpdates=update.catch(()=>{});
  return update;
}
const logError=message=>remember(stats=>({errors:[...(stats.errors||[]),new Date().toLocaleTimeString("pt-BR")+" "+String(message).slice(0,160)].slice(-5)}));

const dbPromise=new Promise((resolve,reject)=>{
  const request=indexedDB.open("siga-outbox",1);
  request.onupgradeneeded=()=>request.result.createObjectStore("jobs",{keyPath:"id"});
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
});
async function listJobs() {
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{
    const request=db.transaction("jobs").objectStore("jobs").getAll();
    request.onsuccess=()=>resolve(request.result.sort((a,b)=>a.created-b.created));
    request.onerror=()=>reject(request.error);
  });
}
async function enqueue(job) {
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("jobs","readwrite");
    const store=tx.objectStore("jobs");
    const request=store.getAll();
    let failure;
    request.onsuccess=()=>{
      const existing=request.result;
      if(existing.some(item=>item.id===job.id))return;
      if(existing.length>=MAX_QUEUE_ITEMS||existing.reduce((sum,item)=>sum+item.bytes,0)+job.bytes>MAX_QUEUE_BYTES){
        failure=new Error("Fila local cheia. Verifique a conexão antes de capturar mais fotos.");tx.abort();return;
      }
      store.add(job);
    };
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(failure||tx.error);
    tx.onerror=()=>reject(tx.error);
  });
}
async function removeJob(id) {
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("jobs","readwrite");tx.objectStore("jobs").delete(id);
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
  });
}
async function markFailed(job,error) {
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("jobs","readwrite");
    tx.objectStore("jobs").put({...job,failed:true,error:String(error.message).slice(0,100)});
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
  });
}
async function retryFailed() {
  const db=await dbPromise;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("jobs","readwrite"),store=tx.objectStore("jobs");
    const request=store.getAll();
    request.onsuccess=()=>request.result.filter(job=>job.failed).forEach(job=>store.put({...job,failed:false}));
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);
  });
}
async function queueStatus() {
  const jobs=await listJobs();
  return {queued:jobs.length,queuedPhotos:jobs.filter(job=>job.path.endsWith("/photos")).length,failed:jobs.filter(job=>job.failed).length,queuedMB:Math.round(jobs.reduce((sum,job)=>sum+job.bytes,0)/1048576*10)/10};
}
async function updateBadge() {
  const {stats={},page={}}=await chrome.storage.local.get(["stats","page"]);
  const count=(await queueStatus()).queued;
  const fresh=(value,minutes)=>value&&Date.now()-new Date(value).getTime()<minutes*60000;
  if(page.sessionLost){await chrome.action.setBadgeText({text:"SAIU"});await chrome.action.setBadgeBackgroundColor({color:"#b91c1c"});return;}
  const color=!stats.serverOk?"#b91c1c":count||!fresh(page.at,3)||!fresh(stats.listAt,15)?"#b45309":"#15803d";
  const text=count?String(Math.min(count,99)):!stats.serverOk?"!":color==="#15803d"?"OK":"…";
  await chrome.action.setBadgeText({text});await chrome.action.setBadgeBackgroundColor({color});
  await remember(await queueStatus());
}
function flush() {
  if(flushing)return flushing;
  flushing=(async()=>{
    try{
      for(const job of await listJobs()){
        if(job.failed)continue;
        let result;
        try{result=await call(job.path,job.body)}
        catch(error){
          if([400,413,422].includes(error.status)){
            await markFailed(job,error);await logError("Envio rejeitado: "+error.message);continue;
          }
          throw error;
        }
        await removeJob(job.id);
        if(job.path.endsWith("/photos")&&result.saved)await remember(stats=>({photosSent:(stats.photosSent||0)+1,lastPhotoAt:new Date().toISOString()}));
        if(job.path==="/api/integrations/siga")await remember({listAt:new Date().toISOString(),listCapturedAt:job.body.captured_at,listRead:job.total,listSaved:result.saved});
      }
      await remember({serverOk:true,serverAt:new Date().toISOString()});
    }catch(error){
      await remember({serverOk:false,serverAt:new Date().toISOString()});
      await logError("Envio pendente: "+error.message);
    }finally{
      await updateBadge();
    }
  })().finally(()=>{flushing=null});
  return flushing;
}
async function cycle() {
  try{
    const status=await call("/api/integrations/siga/status");
    await remember({serverOk:true,serverAt:new Date().toISOString(),server:status});
    await flush();
    const updated=await call("/api/integrations/siga/status");
    await remember({server:updated});
  }catch(error){
    await remember({serverOk:false,serverAt:new Date().toISOString()});
    await logError("Servidor: "+error.message);
  }
  await updateBadge();
}
// Aviso na área de trabalho, uma vez por problema (volta a avisar depois que o problema some).
async function alertOnce(kind,active,message){
  const {alerts={}}=await chrome.storage.local.get("alerts");
  if(active&&!alerts[kind])chrome.notifications.create("siga-"+kind,{type:"basic",iconUrl:"icon.png",title:"Ponte SIGA",message,priority:2});
  if(!active)chrome.notifications.clear("siga-"+kind);
  if(!!alerts[kind]!==active)await chrome.storage.local.set({alerts:{...alerts,[kind]:active}});
}
async function pageState(state,tab){
  await chrome.storage.local.set({page:{...state,at:new Date().toISOString(),tabId:tab?.id}});
  // Não deixa o Chrome descartar a aba do SIGA para economizar memória.
  if(tab?.id!==undefined&&tab.autoDiscardable!==false)await chrome.tabs.update(tab.id,{autoDiscardable:false}).catch(()=>{});
  await alertOnce("login",!!state.sessionLost,"O SIGA pediu login de novo. Entre no SIGA e abra a lista do \"setup manutenção\" para a ponte voltar a atualizar.");
  if(!state.sessionLost)await alertOnce("aba",false,"");
  await updateBadge();
}
async function checkPage(){
  const {page={}}=await chrome.storage.local.get("page");
  const stale=!page.at||Date.now()-new Date(page.at).getTime()>5*60000;
  await alertOnce("aba",stale&&!!page.at&&workTime(),"A aba do SIGA parou de responder ou foi fechada. Abra o SIGA neste Chrome para a ponte continuar.");
}
const minutesSince=value=>value?(Date.now()-new Date(value).getTime())/60000:Infinity;
const workTime=(now=new Date())=>now.getDay()>0&&now.getDay()<6&&now.getHours()>=7&&now.getHours()<18;
/** Decide o que fazer com a aba do SIGA: "open", "reload", "help" ou nada. */
function nextStep({enabled,working,tab,page,seenAt,openedAt,reloadedAt,tries}){
  if(!enabled||!working)return "";
  if(!tab)return minutesSince(openedAt)>=REOPEN_MINUTES?"open":"";
  // Pediu login: só a pessoa pode entrar. Atualizar não ajudaria.
  if(page.sessionLost||tab.status==="loading")return "";
  if(minutesSince(seenAt)<REFRESH_MINUTES||minutesSince(reloadedAt)<REFRESH_MINUTES)return "";
  // Nunca recarrega a aba que está à vista nem uma usada há pouco.
  if(tab.active||(page.usedAt&&minutesSince(page.usedAt)<REFRESH_MINUTES))return "";
  return tries>=MAX_TRIES?"help":"reload";
}
async function keepAlive(){
  const {keepOpen=true,page={},siga={}}=await chrome.storage.local.get(["keepOpen","page","siga"]);
  const tabs=await chrome.tabs.query({url:SIGA_ORIGIN+"/*"});
  const tab=tabs.find(item=>item.id===page.tabId)||tabs[0];
  const step=nextStep({enabled:keepOpen,working:workTime(),tab,page,...siga,tries:siga.tries||0});
  const now=new Date().toISOString();
  if(step==="open"){
    await chrome.storage.local.set({siga:{...siga,openedAt:now,reloadedAt:now,tries:0}});
    await chrome.tabs.create({url:SIGA_ORIGIN+"/",pinned:true,active:false});
  }else if(step==="reload"){
    await chrome.storage.local.set({siga:{...siga,reloadedAt:now,tries:(siga.tries||0)+1}});
    await chrome.tabs.reload(tab.id);
  }
  await alertOnce("lista",step==="help","O SIGA está conectado, mas a lista não está chegando. Abra a lista do \"setup manutenção\" uma vez.");
}
// Clicar no aviso leva direto à aba do SIGA.
async function showSiga(){
  const [tab]=await chrome.tabs.query({url:SIGA_ORIGIN+"/*"});
  if(!tab){await chrome.tabs.create({url:SIGA_ORIGIN+"/"});return}
  await chrome.tabs.update(tab.id,{active:true});await chrome.windows.update(tab.windowId,{focused:true});
}
chrome.notifications.onClicked.addListener(id=>{if(id.startsWith("siga-"))void showSiga()});
function validSender(sender){
  try{return !!sender.tab&&new URL(sender.url||sender.tab.url).origin===SIGA_ORIGIN}catch{return false}
}
async function accept(message){
  let body,path,id;
  if(message.type==="siga-activities"){
    if(!Array.isArray(message.activities)||message.activities.length>3000)throw new Error("Lista inválida.");
    body={activities:message.activities,captured_at:message.captured_at||new Date().toISOString()};
    path="/api/integrations/siga";id="list:"+crypto.randomUUID();
    const {siga={}}=await chrome.storage.local.get("siga");
    await chrome.storage.local.set({siga:{...siga,seenAt:new Date().toISOString(),tries:0}});
  }else if(message.type==="siga-photo"){
    const photo=message.photo;
    if(!photo||!/^\d{1,20}$/.test(photo.file_id)||!/^\d{1,15}$/.test(photo.aid)||typeof photo.image!=="string"||photo.image.length>14*1024*1024)throw new Error("Foto inválida.");
    body=photo;path="/api/integrations/siga/photos";id="photo:"+photo.file_id;
  }else throw new Error("Mensagem inválida.");
  const bytes=new TextEncoder().encode(JSON.stringify(body)).length;
  await enqueue({id,path,body,total:message.total,bytes,created:Date.now()});
  await remember(await queueStatus());
  // A resposta confirma persistência local. A entrega pode acontecer posteriormente.
  void flush();
}
chrome.runtime.onInstalled.addListener(()=>{chrome.alarms.create("ciclo",{periodInMinutes:1});void cycle()});
chrome.runtime.onStartup.addListener(()=>{chrome.alarms.create("ciclo",{periodInMinutes:1});void cycle()});
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==="ciclo")void cycle().then(checkPage).then(keepAlive).catch(error=>logError("Aba do SIGA: "+error.message))});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message?.type==="verificar-agora"&&sender.id===chrome.runtime.id&&String(sender.url||"").startsWith(chrome.runtime.getURL("options.html"))){
    void retryFailed().then(cycle).then(()=>reply({ok:true}),()=>reply({ok:false}));return true;
  }
  if(message?.type==="abrir-siga"&&sender.id===chrome.runtime.id&&!sender.tab){void showSiga();return}
  if(!validSender(sender))return;
  if(message?.type==="siga-state"){
    void pageState(message.state,sender.tab);return;
  }
  if(message?.type==="siga-activities"||message?.type==="siga-photo"){
    void accept(message).then(()=>reply({ok:true}),async error=>{await logError(error.message);reply({ok:false,error:error.message})});
    return true;
  }
});
