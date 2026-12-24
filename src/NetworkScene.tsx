import {memo} from 'react';

// A lua é desenhada no contêiner para preservar a proporção em telas largas.
export default memo(function NetworkScene(){
  return (
   <div className="network-scene" aria-hidden="true">
    <svg viewBox="0 0 1000 620" preserveAspectRatio="none">
     <defs>
      <linearGradient id="sp-night" x2="0" y2="1"><stop stopColor="var(--network-sky)"/><stop offset=".59" stopColor="var(--network-horizon)"/><stop offset=".78" stopColor="#ae829b"/><stop offset=".95" stopColor="#f7b982"/></linearGradient>
      <pattern id="sp-stars" width="253" height="165" patternUnits="userSpaceOnUse"><g fill="#f5ffff"><circle cx="7" cy="42" r="1"/><circle cx="143" cy="76" r=".9"/><circle cx="97" cy="141" r="1.45"/><circle cx="57" cy="70" r=".7"/><circle cx="212" cy="25" r="1"/><circle cx="196" cy="131" r=".9"/><circle cx="48" cy="109" r=".6"/></g></pattern>
      <pattern id="sp-buildings" patternUnits="userSpaceOnUse" width="171" height="120"><path fill="#10284b" d="M0 120V38H12V16H42V51H64V32H93V3H120V54H143V36H171V120Z"/><path stroke="#ffcd85" strokeWidth="2.6" strokeDasharray="3 6 2 9" d="M17 25h22M14 37h18M68 42h17M98 15h18M101 26h12M96 38h21M8 69h159M0 76h171M11 84h146M147 44h21"/></pattern>
      <g id="sp-tower" fill="none" stroke="#0b213e" strokeLinejoin="round">
       <path strokeWidth="5" d="M-53 335L-23 213L-10 86L0 0L10 86L23 213L53 335M-65 66L-10 37H10L65 66ZM-81 127L-16 97H16L81 127ZM-15 132L-52 200L-60 335M15 132L52 200L60 335"/>
       <path strokeWidth="2.4" d="M-8 38L11 65L-14 98L17 126L-21 171L24 217L-38 270L50 333M8 38L-11 65L14 98L-17 126L21 171L-24 217L38 270L-50 333M-36 269H36M-21 201H21M-42 69V55L-16 66L-10 39M42 69V55L16 66L10 39M-18 127L-32 106L-48 126L-57 116M18 127L32 106L48 126L57 116M-53 200L-22 216L-57 264L-33 267L-60 330M53 200L22 216L57 264L33 267L60 330"/>
       <path strokeWidth="5" strokeDasharray="2 2" d="M-63 67v17M63 67v17M-79 128v17M79 128v17"/>
       <circle r="3.2" fill="#ff956e" stroke="none"/>
      </g>
      <path id="sp-wire-1" d="M-70 138Q32 226 102 258Q255 341 345 345Q522 387 684 303Q778 315 869 230Q930 233 1080 112"/>
      <path id="sp-wire-2" d="M-70 225Q46 315 228 258Q300 313 405 345Q532 405 746 303Q833 316 982 230L1077 167"/>
      <path id="sp-wire-3" d="M-60 264Q44 350 86 319Q232 397 336 374Q568 440 677 335Q798 351 854 285Q954 310 1110 211"/>
      <path id="sp-wire-4" d="M-20 340Q131 379 244 319Q319 382 413 374Q552 436 752 335Q900 369 997 285L1100 203"/>
      <filter id="sp-bloom" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
     </defs>
     <rect width="1000" height="620" fill="url(#sp-night)"/>
     <rect width="1000" height="350" fill="url(#sp-stars)" opacity=".7" className="network-twinkle"/>
     <path fill="#455177" d="M0 418L112 381 178 408 262 387 399 438 659 393 782 416 890 390 1000 405V620H0Z"/>
     <path fill="#223b5d" d="M0 395L54 416 178 462 321 418 643 452 728 413 802 431 897 406 1000 374V620H0Z"/>
     <rect y="480" width="1000" height="120" fill="url(#sp-buildings)"/>
     <g fill="#ffdfac" className="network-twinkle" stroke="#ffcf90" strokeDasharray="4 11 2 6 9 4 1 9" strokeWidth="2"><path d="M0 537H1000M0 544H1000M30 550H970M12 562H1000"/></g>
     <g fill="none" stroke="#91d6ff" opacity=".85"><use href="#sp-wire-1"/><use href="#sp-wire-2"/><use href="#sp-wire-3"/><use href="#sp-wire-4"/></g>
     <g stroke="#66eeff" strokeWidth="9" fill="none" strokeLinecap="round" filter="url(#sp-bloom)"><use href="#sp-wire-1" className="network-flow"/><use href="#sp-wire-3" className="network-flow" style={{animationDelay:"-3s"}}/></g>
     <g stroke="#dcfcff" strokeWidth="3.5" fill="none" strokeLinecap="round"><use href="#sp-wire-1" className="network-flow"/><use href="#sp-wire-3" className="network-flow" style={{animationDelay:"-3s"}}/></g>
     <use href="#sp-tower" transform="translate(375 305) scale(.48)"/><use href="#sp-tower" transform="translate(715 260) scale(.52)"/><use href="#sp-tower" transform="translate(165 174)"/><use href="#sp-tower" transform="translate(925 155) scale(.9)"/>
     <path fill="#0a1c37" d="M0 470Q124 493 175 494T288 551Q422 585 600 541L787 524 906 443 1000 426V620H0Z"/>
     <path fill="#07172d" d="M0 511Q190 499 333 575T712 576Q814 555 1000 486V620H0Z"/>
     </svg>
   </div>
  );
});
