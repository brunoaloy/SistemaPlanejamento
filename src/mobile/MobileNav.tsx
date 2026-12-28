import {useEffect,useRef} from 'react';
import type {LucideIcon} from 'lucide-react';
import {MoreHorizontal,UserRound,X} from 'lucide-react';
import {sectionLabel} from '../accounts/permissions';

type Item=readonly [string,LucideIcon];
type Props={daily:readonly Item[];favorites:readonly Item[];groups:readonly {readonly id:string;readonly label:string;readonly items:readonly Item[]}[];section:string;active:string;badges:Record<string,{count:number;label:string}|undefined>;onNavigate:(section:string)=>void};
const BAR:[string,string][]=[['Meu dia','Meu dia'],['Calendário','Agenda'],['Mapa','Mapa'],['Cadastro de serviços','Ordens']];

export default function MobileNav({daily,favorites,groups,section,active,badges,onNavigate}:Props){
 const sheet=useRef<HTMLDialogElement>(null);
 useEffect(()=>sheet.current?.close(),[section]);
 const main=BAR.flatMap(([name,label])=>{const item=daily.find(([key])=>key===name);return item?[{name,label,Icon:item[1]}]:[]});
 const rest=[
  {label:'Favoritos',items:favorites},
  {label:'Dia a dia',items:daily.filter(([name])=>!BAR.some(([key])=>key===name))},
  ...groups,{label:'Conta',items:[['Configurações',UserRound]] as readonly Item[]}
 ].filter(group=>group.items.length>0);
 const pending=Object.values(badges).reduce((sum,item)=>sum+(item?.count||0),0);
 const badge=(count:number,label:string)=>count>0&&<span className="rail-badge" aria-label={`${count} ${label}`}>{count>99?'99+':count}</span>;
 function go(name:string){sheet.current?.close();window.scrollTo(0,0);onNavigate(name)}
 return <>
  <nav className="tabbar" aria-label="Navegação principal">
   {main.map(({name,label,Icon})=><button key={name} type="button" aria-current={active===name?'page':undefined} onClick={()=>go(name)}><Icon size={21} aria-hidden="true"/>{label}</button>)}
   <button type="button" aria-haspopup="dialog" data-active={!main.some(item=>item.name===active)||undefined} onClick={()=>sheet.current?.showModal()}><MoreHorizontal size={21} aria-hidden="true"/>Mais{badge(pending,'pendentes')}</button>
  </nav>
  <dialog ref={sheet} className="more-sheet" aria-label="Todas as telas" onClick={event=>{if(event.target===sheet.current)sheet.current?.close()}}>
   <div className="more-head"><h2>Todas as telas</h2><button type="button" aria-label="Fechar" onClick={()=>sheet.current?.close()}><X size={20}/></button></div>
   {rest.map(group=><section key={group.label} aria-label={group.label}><h3>{group.label}</h3><div>{group.items.map(([name,Icon])=><button key={name} type="button" aria-current={active===name||section===name?'page':undefined} onClick={()=>go(name)}><Icon size={19} aria-hidden="true"/><span>{sectionLabel(name)}</span>{badge(badges[name]?.count||0,badges[name]?.label||'')}</button>)}</div></section>)}
  </dialog>
 </>;
}
