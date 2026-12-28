window.addEventListener("message", async event=>{
  if(event.source!==window||event.origin!==location.origin||!event.data)return;
  const data=event.data;
  if(data.__sigaEstado===true){
    const {templateReady,listReady,sessionLost,usedAt,queue,current,sent,checked,errors}=data;
    chrome.runtime.sendMessage({type:"siga-state",state:{templateReady,listReady,sessionLost,usedAt,queue,current,sent,checked,errors}}).catch(()=>{});
    return;
  }
  let message;
  if(data.__sigaPonte===true)message={type:"siga-activities",activities:data.activities,total:data.total,captured_at:data.captured_at};
  else if(data.__sigaFoto===true){const {aid,file_id,form,name,image,thumb}=data;message={type:"siga-photo",photo:{aid,file_id,form,name,image,thumb}}}
  else return;
  let result;
  try{result=await chrome.runtime.sendMessage(message)}
  catch(error){result={ok:false,error:"Extensão indisponível: "+error.message}}
  window.postMessage({__sigaAck:true,requestId:data.requestId,ok:!!result?.ok,error:result?.error||""},location.origin);
});
