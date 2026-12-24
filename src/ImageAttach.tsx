import {useEffect,useRef,useState} from 'react';
import type {ClipboardEvent} from 'react';
import {ImagePlus,X} from 'lucide-react';
import './imageAttach.css';

export const MAX_IMAGES=3;
const TARGET=300*1024,SIDE=1600;

// Reduz o print antes de enviar: até 1600 px e, em geral, até 300 KB.
async function shrink(file:File){
 const url=URL.createObjectURL(file);
 try{
  const image=await new Promise<HTMLImageElement>((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(Error('Não foi possível ler a imagem.'));img.src=url});
  let result='';
  for(const [side,quality] of [[SIDE,.85],[SIDE,.7],[1280,.65],[1000,.55]]){
   const scale=Math.min(1,side/Math.max(image.naturalWidth,image.naturalHeight));
   const canvas=document.createElement('canvas');
   canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
   const context=canvas.getContext('2d')!;
   context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
   context.drawImage(image,0,0,canvas.width,canvas.height);
   result=canvas.toDataURL('image/jpeg',quality);
   if(result.length*.75<=TARGET)break;
  }
  return result;
 }finally{URL.revokeObjectURL(url)}
}

export function useImages(){
 const [images,setImages]=useState<string[]>([]);
 const [note,setNote]=useState('');
 const [working,setWorking]=useState(false);
 async function add(files:File[]){
  const pictures=files.filter(file=>file.type.startsWith('image/'));
  if(!pictures.length){if(files.length)setNote('Só dá para anexar imagens.');return}
  setNote('');setWorking(true);
  try{
   const ready:string[]=[];
   for(const file of pictures.slice(0,MAX_IMAGES))ready.push(await shrink(file));
   if(images.length+pictures.length>MAX_IMAGES)setNote(`Cada envio aceita até ${MAX_IMAGES} imagens.`);
   setImages(previous=>[...previous,...ready].slice(0,MAX_IMAGES));
  }catch(failure){setNote(failure instanceof Error?failure.message:'Não foi possível ler a imagem.')}
  finally{setWorking(false)}
 }
 // Texto copiado de planilhas também traz uma imagem junto: nesse caso vale o texto.
 function paste(event:ClipboardEvent){
  const files=[...event.clipboardData.files];
  if(!files.length||event.clipboardData.getData('text/plain'))return;
  event.preventDefault();void add(files);
 }
 return {images,note,working,add,paste,remove:(index:number)=>setImages(previous=>previous.filter((_,item)=>item!==index)),clear:()=>{setImages([]);setNote('')}};
}

export function ImagePicker({state,disabled,label}:{state:ReturnType<typeof useImages>;disabled?:boolean;label?:string}){
 const input=useRef<HTMLInputElement>(null);
 return <>
  <input ref={input} type="file" accept="image/*" multiple hidden onChange={event=>{void state.add([...event.target.files||[]]);event.target.value=''}}/>
  <button type="button" className="image-add" disabled={disabled||state.working||state.images.length>=MAX_IMAGES} aria-label="Anexar imagem" title="Anexar imagem. Também dá para colar com Ctrl+V." onClick={()=>input.current?.click()}><ImagePlus size={17} aria-hidden="true"/>{label&&<span>{state.working?'Preparando…':label}</span>}</button>
 </>;
}

export function ImageDrafts({state,disabled}:{state:ReturnType<typeof useImages>;disabled?:boolean}){
 if(!state.images.length&&!state.note)return null;
 return <div className="image-drafts">
  {state.images.map((image,index)=><span key={index} className="image-draft"><img src={image} alt={`Imagem ${index+1} para enviar`}/><button type="button" disabled={disabled} aria-label={`Tirar a imagem ${index+1}`} onClick={()=>state.remove(index)}><X size={14}/></button></span>)}
  {state.note&&<span role="status" className="image-note">{state.note}</span>}
 </div>;
}

// Miniaturas das imagens já enviadas; o clique abre em tamanho grande.
export function ImageStrip({ids}:{ids?:number[]}){
 const [open,setOpen]=useState<number|null>(null);
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(open!==null&&!dialog.current?.open)dialog.current?.showModal()},[open]);
 if(!ids?.length)return null;
 return <div className="image-strip">
  {ids.map((id,index)=><button key={id} type="button" title="Ver a imagem grande" onClick={()=>setOpen(id)}><img src={'/api/report-images/'+id} alt={`Imagem ${index+1} anexada`}/></button>)}
  {open!==null&&<dialog ref={dialog} className="image-viewer" aria-label="Imagem anexada" onCancel={event=>{event.preventDefault();event.stopPropagation();setOpen(null)}} onClick={event=>{if(event.target===event.currentTarget)setOpen(null)}}>
   <button type="button" className="image-viewer-close" aria-label="Fechar imagem" onClick={()=>setOpen(null)}><X size={18}/></button>
   <img src={'/api/report-images/'+open} alt="Imagem anexada em tamanho grande"/>
  </dialog>}
 </div>;
}
