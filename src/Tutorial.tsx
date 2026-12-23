import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import type {Lesson} from './lessons';

type Box={top:number;left:number;width:number;height:number};
const visible=(element:Element)=>{const box=element.getBoundingClientRect();return box.width>0&&box.height>0};
export function findTarget(target:string):HTMLElement|null{
 const list=target.startsWith('botao:')?[...document.querySelectorAll<HTMLElement>('main button')].filter(button=>button.innerText.trim().startsWith(target.slice(6))):[...document.querySelectorAll<HTMLElement>(target)];
 return list.find(visible)||null;
}

// Conduz uma aula: escurece a tela, realça a parte explicada e só libera o clique quando o passo pede.
export default function Tutorial({lesson:given,number,total,onNavigate,onFinish,onLater}:{lesson:Lesson;number:number;total:number;onNavigate:(section:string)=>void;onFinish:()=>void;onLater:()=>void}){
 // A aula fica fixa enquanto está aberta: as atualizações da tela não podem reiniciar o passo.
 const [lesson]=useState(given);
 const [index,setIndex]=useState(0),[box,setBox]=useState<Box|null>(null),[searching,setSearching]=useState(true);
 const card=useRef<HTMLElement>(null),[place,setPlace]=useState<{top:number;left:number}|null>(null);
 const step=lesson.steps[index],last=index===lesson.steps.length-1;
 const at=useRef('');
 const navigate=useRef(onNavigate);navigate.current=onNavigate;
 const later=useRef(onLater);later.current=onLater;
 function next(){if(last)onFinish();else setIndex(index+1)}
 const advance=useRef(next);advance.current=next;

 useEffect(()=>{
  setBox(null);setSearching(!!step.target);
  // Só troca de tela quando muda: reabrir a mesma fecharia o painel que a pessoa acabou de abrir.
  if(step.section&&step.section!==at.current){at.current=step.section;navigate.current(step.section)}
  if(!step.target){window.scrollTo({top:0});return}
  let found:HTMLElement|null=null,stopped=false;const started=Date.now();
  const click=()=>window.setTimeout(()=>{if(!stopped)advance.current()},450);
  const timer=window.setInterval(()=>{
   const element=findTarget(step.target!);
   if(element!==found){
    found?.removeEventListener('click',click);found=element;
    if(element){
     element.scrollIntoView({block:element.offsetHeight>window.innerHeight*.6?'start':'center',behavior:'auto'});
     if(element.offsetHeight>window.innerHeight*.6)window.scrollBy(0,-90);
     if(step.act)element.addEventListener('click',click,{once:true});
    }
   }
   if(element){
    const now=element.getBoundingClientRect(),top=Math.max(now.top-6,4),left=Math.max(now.left-6,4);
    const fresh={top,left,width:Math.min(now.right+6,window.innerWidth-4)-left,height:Math.min(now.bottom+6,window.innerHeight-4)-top};
    setBox(old=>old&&Math.abs(old.top-fresh.top)+Math.abs(old.left-fresh.left)+Math.abs(old.width-fresh.width)+Math.abs(old.height-fresh.height)<2?old:fresh);
    setSearching(false);
   }else{setBox(null);if(Date.now()-started>2500)setSearching(false)}
  },120);
  return ()=>{stopped=true;window.clearInterval(timer);found?.removeEventListener('click',click)};
 },[step]);

 // O cartão fica onde houver espaço, sem cobrir o realce sempre que possível.
 useLayoutEffect(()=>{
  const own=card.current?.getBoundingClientRect();if(!own)return;
  const gap=14,width=window.innerWidth,height=window.innerHeight,clamp=(value:number,limit:number)=>Math.max(12,Math.min(value,limit-12));
  if(!box){setPlace({top:Math.max(12,(height-own.height)/2),left:Math.max(12,(width-own.width)/2)});return}
  const left=clamp(box.left,width-own.width),top=clamp(box.top,height-own.height);
  setPlace(box.top+box.height+gap+own.height<height?{top:box.top+box.height+gap,left}:box.top-gap-own.height>0?{top:box.top-gap-own.height,left}
   :box.left+box.width+gap+own.width<width?{top,left:box.left+box.width+gap}:box.left-gap-own.width>0?{top,left:box.left-gap-own.width}:{top:height-own.height-20,left:width-own.width-20});
 },[box,index,searching]);
 useEffect(()=>{card.current?.focus()},[index]);
 useEffect(()=>{const key=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();later.current()}};window.addEventListener('keydown',key,true);return ()=>window.removeEventListener('keydown',key,true)},[]);

 const acting=!!step.act&&!!box;
 const shade=box?[{top:0,left:0,right:0,height:box.top},{top:box.top+box.height,left:0,right:0,bottom:0},{top:box.top,left:0,width:box.left,height:box.height},{top:box.top,left:box.left+box.width,right:0,height:box.height}]:[{top:0,left:0,right:0,bottom:0}];
 return <div className="tutorial" data-searching={searching||undefined}>
  {shade.map((style,part)=><div key={part} className="tutorial-shade" style={style}/>)}
  {box&&<div className="tutorial-focus" data-act={acting||undefined} style={box}/>}
  <section ref={card} className="tutorial-card" role="dialog" aria-label={`Aula ${number}: ${lesson.title}`} tabIndex={-1} style={place||{visibility:'hidden'}}>
   <small>Aula {number} de {total}: {lesson.title}</small>
   <h2>{step.title}</h2>
   <p>{step.text}</p>
   <div className="tutorial-dots" aria-label={`Passo ${index+1} de ${lesson.steps.length}`}>{lesson.steps.map((_,dot)=><i key={dot} data-on={dot===index||undefined} data-done={dot<index||undefined}/>)}</div>
   <div className="guide-actions">
    <button type="button" className="tutorial-later" onClick={onLater}>Continuar outra hora</button>
    {index>0&&<button type="button" onClick={()=>setIndex(index-1)}>Voltar</button>}
    <button type="button" className={acting?undefined:'primary'} onClick={next}>{last?'Concluir aula':acting?'Pular este':'Próximo'}</button>
   </div>
  </section>
 </div>;
}
