import {useEffect,useRef,type ReactNode} from 'react';
import {Ellipsis} from 'lucide-react';

// Guarda o que se usa de vez em quando, para a tela mostrar só o do dia a dia.
export default function MoreMenu({children}:{children:ReactNode}){
 const menu=useRef<HTMLDetailsElement>(null);
 useEffect(()=>{
  const close=(event:Event)=>{if(menu.current?.open&&!menu.current.contains(event.target as Node))menu.current.open=false};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&menu.current?.open){menu.current.open=false;menu.current.querySelector('summary')?.focus()}};
  document.addEventListener('mousedown',close);document.addEventListener('keydown',escape);
  return ()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',escape)};
 },[]);
 return <details ref={menu} className="more-menu"><summary aria-label="Mais opções" title="Mais opções"><Ellipsis size={18}/></summary>
  <div onClick={event=>{if((event.target as HTMLElement).closest('button')&&menu.current)menu.current.open=false}}>{children}</div>
 </details>;
}
