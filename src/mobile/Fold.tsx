import type {ReactNode} from 'react';
import {ChevronDown} from 'lucide-react';
import {useMobile} from './useMobile';
/** No celular guarda o conteúdo atrás de um título; no computador mostra direto. */
export default function Fold({title,children}:{title:string;children:ReactNode}){
 const mobile=useMobile();
 if(!mobile)return <>{children}</>;
 return <details className="fold"><summary>{title}<ChevronDown size={18} aria-hidden="true"/></summary><div>{children}</div></details>;
}
