declare const __APP_VERSION__:string;

// Erros da própria página nesta aba, para irem junto do chamado. Ficam só na memória, sem o que a pessoa digitou.
const errors:{at:string;text:string}[]=[];
function keep(text:unknown){
 const clean=String(text||'').slice(0,200);
 if(!clean||errors[errors.length-1]?.text===clean)return;
 errors.push({at:new Date().toISOString(),text:clean});if(errors.length>5)errors.shift();
}
window.addEventListener('error',event=>keep(event.message));
window.addEventListener('unhandledrejection',event=>{if((event.reason as Error)?.name!=='AbortError')keep((event.reason as Error)?.message||event.reason)});

export const clientContext=()=>({version:__APP_VERSION__,width:window.innerWidth,height:window.innerHeight,browser:/Edg\//.test(navigator.userAgent)?'Edge':/Firefox\//.test(navigator.userAgent)?'Firefox':/Chrome\//.test(navigator.userAgent)?'Chrome':'outro',errors:[...errors]});
