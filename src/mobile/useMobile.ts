import {useSyncExternalStore} from 'react';
// Só telas de celular; de 641 px para cima nada muda.
const phone=window.matchMedia('(max-width:640px)');
const subscribe=(change:()=>void)=>{phone.addEventListener('change',change);return ()=>phone.removeEventListener('change',change)};
export const useMobile=()=>useSyncExternalStore(subscribe,()=>phone.matches);
