import {useEffect,useRef,useState} from 'react';
import type {LucideIcon} from 'lucide-react';
import {UserRound} from 'lucide-react';
import {sectionLabel} from './accounts/permissions';
import './navRail.css';

type Item=readonly [string,LucideIcon];
type Group={readonly id:string;readonly label:string;readonly icon:LucideIcon;readonly items:readonly Item[]};
type Props={
 daily:readonly Item[];favorites:readonly Item[];groups:readonly Group[];
 section:string;active:string;badges:Record<string,{count:number;label:string}|undefined>;
 onNavigate:(section:string)=>void;
};
// Nomes curtos para caber embaixo do ícone; o nome inteiro fica na dica e no leitor de tela.
const SHORT:Record<string,string>={'Cadastro de serviços':'Cadastro','Chat dos admins':'Chat','Agenda de emergências':'Emergências','Atualizar sistema':'Atualizar','Central operacional':'Central','Agente moderador':'Agente','Assistente de IA':'Assistente'};

export default function NavRail({daily,favorites,groups,section,active,badges,onNavigate}:Props){
 const [open,setOpen]=useState('');
 const [top,setTop]=useState(0);
 const rail=useRef<HTMLElement>(null),panel=useRef<HTMLDivElement>(null),opener=useRef<HTMLButtonElement|null>(null);
 useEffect(()=>setOpen(''),[section]);
 useEffect(()=>{
  if(!open)return;
  const outside=(event:Event)=>{if(!panel.current?.contains(event.target as Node)&&!opener.current?.contains(event.target as Node))setOpen('')};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){event.stopPropagation();setOpen('');opener.current?.focus()}};
  const shut=()=>setOpen('');
  const node=rail.current;
  document.addEventListener('pointerdown',outside);document.addEventListener('focusin',outside);document.addEventListener('keydown',escape,true);
  window.addEventListener('resize',shut);node?.addEventListener('scroll',shut);
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('focusin',outside);document.removeEventListener('keydown',escape,true);window.removeEventListener('resize',shut);node?.removeEventListener('scroll',shut)};
 },[open]);
 function toggle(group:Group,button:HTMLButtonElement){
  opener.current=button;
  // O painel abre ao lado do botão, sem passar do fim da tela.
  const height=group.items.length*40+52;
  setTop(Math.max(8,Math.min(button.getBoundingClientRect().top,window.innerHeight-height-8)));
  setOpen(current=>current===group.id?'':group.id);
 }
 function go(name:string){setOpen('');onNavigate(name)}
 const badge=(name:string)=>{const item=badges[name];return item&&item.count>0?<span className="rail-badge" aria-label={`${item.count} ${item.label}`}>{item.count>99?'99+':item.count}</span>:null};
 const link=([name,Icon]:Item)=><button key={name} type="button" className="rail-button" title={sectionLabel(name)} aria-label={sectionLabel(name)+(badges[name]?.count?`, ${badges[name]!.count} ${badges[name]!.label}`:'')} aria-current={active===name?'page':undefined} onClick={()=>go(name)}><Icon size={19} aria-hidden="true"/><span className="rail-label">{SHORT[name]||sectionLabel(name)}</span>{badge(name)}</button>;
 return <aside className="rail" ref={rail} data-open={!!open||undefined} aria-label="Sistema de Planejamento">
  <img className="rail-logo" src="/planejamento.ico?v=2" alt="" width={34} height={34}/>
  <nav id="planning-nav" aria-label="Navegação principal">
   {daily.map(link)}
   {favorites.length>0&&<div className="rail-part" role="group" aria-label="Favoritos">{favorites.map(link)}</div>}
   <div className="rail-part">{groups.map(group=>{
    const Icon=group.icon,shown=open===group.id,controls='nav-group-'+group.id;
    const pending=group.items.reduce((sum,[name])=>sum+(badges[name]?.count||0),0);
    return <div key={group.id}>
     <button type="button" className="rail-button nav-group-toggle" title={group.label} aria-expanded={shown} aria-controls={shown?controls:undefined} data-active={group.items.some(([name])=>name===active)||undefined} onClick={event=>toggle(group,event.currentTarget)}>
      <Icon size={19} aria-hidden="true"/><span className="rail-label">{group.label}</span>{pending>0&&<span className="rail-badge" aria-label={pending+' pendentes'}>{pending>99?'99+':pending}</span>}
     </button>
     {shown&&<div id={controls} ref={panel} className="rail-panel" role="group" aria-label={group.label} style={{top}}>
      <p>{group.label}</p>
      {group.items.map(([name,ItemIcon])=><button key={name} type="button" title={sectionLabel(name)} aria-current={active===name?'page':undefined} onClick={()=>go(name)}><ItemIcon size={17} aria-hidden="true"/><span>{sectionLabel(name)}</span>{badge(name)}</button>)}
     </div>}
    </div>;
   })}</div>
  </nav>
  <button type="button" className="rail-button rail-account" title="Meu perfil" aria-label="Meu perfil" aria-current={section==='Configurações'?'page':undefined} onClick={()=>go('Configurações')}><UserRound size={19} aria-hidden="true"/><span className="rail-label">Perfil</span></button>
 </aside>;
}
