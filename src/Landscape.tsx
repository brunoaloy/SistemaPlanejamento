import {memo} from 'react';
import {Pause, Play} from 'lucide-react';
import {useNetworkMotion} from './useNetworkMotion';

const Skyline = memo(function Skyline() {
  return (
    <svg className="skyline" viewBox="0 0 1000 345" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
     <defs>
      <linearGradient id="sp-night" x2="0" y2="1"><stop stopColor="var(--network-sky,#08172e)"/><stop offset=".59" stopColor="var(--network-horizon,#24497b)"/><stop offset=".78" stopColor="#ae829b"/><stop offset=".95" stopColor="#f7b982"/></linearGradient>
      <radialGradient id="sp-moon"><stop stopColor="#a4d6ff" stopOpacity=".45"/><stop offset="1" stopColor="#a4d6ff" stopOpacity="0"/></radialGradient>
      <pattern id="sp-stars" width="253" height="165" patternUnits="userSpaceOnUse"><g fill="#f5ffff"><circle cx="7" cy="42" r="1"/><circle cx="143" cy="76" r=".9"/><circle cx="97" cy="141" r="1.45"/><circle cx="57" cy="70" r=".7"/><circle cx="212" cy="25" r="1"/><circle cx="196" cy="131" r=".9"/><circle cx="48" cy="109" r=".6"/></g></pattern>
      <pattern id="sp-buildings" patternUnits="userSpaceOnUse" width="171" height="120"><path fill="var(--scene-town,#10284b)" d="M0 120V38H12V16H42V51H64V32H93V3H120V54H143V36H171V120Z"/><path stroke="#ffcd85" strokeWidth="2.6" strokeDasharray="3 6 2 9" d="M17 25h22M14 37h18M68 42h17M98 15h18M101 26h12M96 38h21M8 69h159M0 76h171M11 84h146M147 44h21"/></pattern>
      <g id="sp-tower" fill="none" stroke="var(--scene-near,#0b213e)" strokeLinejoin="round">
       <path strokeWidth="5" d="M-53 335L-23 213L-10 86L0 0L10 86L23 213L53 335M-65 66L-10 37H10L65 66ZM-81 127L-16 97H16L81 127ZM-15 132L-52 200L-60 335M15 132L52 200L60 335"/>
       <path strokeWidth="2.4" d="M-8 38L11 65L-14 98L17 126L-21 171L24 217L-38 270L50 333M8 38L-11 65L14 98L-17 126L21 171L-24 217L38 270L-50 333M-36 269H36M-21 201H21M-42 69V55L-16 66L-10 39M42 69V55L16 66L10 39M-18 127L-32 106L-48 126L-57 116M18 127L32 106L48 126L57 116M-53 200L-22 216L-57 264L-33 267L-60 330M53 200L22 216L57 264L33 267L60 330"/>
       <path strokeWidth="5" strokeDasharray="2 2" d="M-63 67v17M63 67v17M-79 128v17M79 128v17"/>
       <circle r="3.2" fill="#ff956e" stroke="none"/>
      </g>
      <path id="sp-wire-1" d="M-30 117Q126 261 264 197Q402 289 530 226Q650 281 765 166Q871 245 1070 128"/>
      <path id="sp-wire-2" d="M-20 192Q164 269 343 197Q414 263 577 226Q752 277 858 166Q976 232 1130 165"/>
      <path id="sp-wire-3" d="M-10 174Q96 296 255 236Q451 331 525 249Q685 304 754 211Q906 284 1080 182"/>
      <path id="sp-wire-4" d="M-10 248Q175 309 353 236Q471 310 583 249Q786 316 870 211Q966 262 1100 233"/>
      <filter id="sp-bloom" x="-20%" y="-60%" width="140%" height="220%"><feGaussianBlur stdDeviation="4"/></filter>
     </defs>
     <rect width="1000" height="345" fill="url(#sp-night)"/>
     <rect width="1000" height="240" fill="url(#sp-stars)" opacity=".7" className="network-twinkle"/>
     <circle cx="632" cy="143" r="99" fill="url(#sp-moon)"/><circle cx="632" cy="143" r="23" fill="#f1f6fd"/>
     <path fill="var(--scene-far,#425178)" d="M0 265L103 249 212 288 352 266 491 298 606 256 685 278 760 267 835 282 1000 226V345H0Z"/>
     <path fill="var(--scene-mid,#223b5d)" d="M0 277L140 249 268 283 429 271 611 314 773 268 824 296 1000 253V345H0Z"/>
     <rect y="282" width="1000" height="115" fill="url(#sp-buildings)"/>
     <g fill="none" stroke="var(--scene-wire,#91d6ff)" strokeWidth="1.3" opacity=".8"><use href="#sp-wire-1"/><use href="#sp-wire-2"/><use href="#sp-wire-3"/><use href="#sp-wire-4"/></g>
     <g stroke="#66eeff" strokeWidth="10" fill="none" strokeLinecap="round" filter="url(#sp-bloom)"><use href="#sp-wire-1" className="network-flow"/><use href="#sp-wire-3" className="network-flow" style={{animationDelay:"-3s"}}/></g>
     <g stroke="#dcfcff" strokeWidth="4" fill="none" strokeLinecap="round"><use href="#sp-wire-1" className="network-flow"/><use href="#sp-wire-3" className="network-flow" style={{animationDelay:"-3s"}}/></g>
     <use href="#sp-tower" transform="translate(304 144) scale(.63)"/><use href="#sp-tower" transform="translate(554 195) scale(.38)"/><use href="#sp-tower" transform="translate(812 104) scale(.74)"/>
     <path fill="var(--scene-near,#0a1c37)" d="M0 268L80 255 256 295 389 323 483 318 646 340 805 314 933 274 1000 267V345H0Z"/>
    </svg>
  );
});

export default function Landscape(){
  const {paused, changeMotion} = useNetworkMotion();
  const label = paused ? 'Retomar animação da rede' : 'Pausar animação da rede';
  return <>
    <div className="skyline-frame" data-paused={paused}><Skyline/></div>
    <button type="button" className="skyline-motion" aria-label={label} title={label} onClick={()=>changeMotion(!paused)}>
      {paused ? <Play size={15}/> : <Pause size={15}/>}
    </button>
  </>;
}
