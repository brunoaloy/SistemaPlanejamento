import {useLayoutEffect,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useMobile} from './mobile/useMobile';
/** No computador, põe as abas e botões da tela na linha do título; no celular ficam onde estão. */
export default function HeaderSlot({children}:{children:ReactNode}){
 const mobile=useMobile(),[slot,setSlot]=useState<HTMLElement|null>(null);
 useLayoutEffect(()=>setSlot(document.getElementById('page-header-slot')),[]);
 return !mobile&&slot?createPortal(children,slot):<>{children}</>;
}
