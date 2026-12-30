import {useEffect,useRef,useState,type ReactNode} from 'react';
import {STICKERS} from './chatGroups';

const EMOJIS:[string,string][]=[
 ['Rostos','😀 😄 😁 😅 😂 🤣 🙂 😉 😊 😍 😘 😋 😜 🤪 😎 🤓 🤔 🤨 😐 🙄 😏 😬 😴 🥱 🤒 🤕 🤯 🥵 🥶 😳 😱 😨 😢 😭 😤 😡 🤬 😇 🤡 💀 🤖 🙈'],
 ['Gestos','👍 👎 👌 🤝 👏 🙌 🙏 💪 👊 ✌️ 🤞 🤙 👋 👉 👈 👆 👇 ☝️ ✍️ 🤷 🤦 🏃 👀 🧠'],
 ['Trabalho','⚡ 🔌 💡 🔧 🔨 🛠️ 🪜 👷 🦺 🚧 🚨 ⚠️ 🚚 🚗 🏗️ 🗺️ 📍 📅 ⏰ ⏳ 📋 📌 📎 📞 📷 💻 🖨️ 📈 📉 💰 🔋 🧯'],
 ['Tempo e outros','☀️ ⛅ 🌧️ ⛈️ 🌩️ 💨 🌈 🌳 🌙 ❄️ ☕ 🍕 🍔 🥩 🍺 🎂 🎉 🎁 🏆 ⚽ 🔥 ⭐ 💯 ✅ ❌ ❓ ❗ ❤️ 💙 💚 💛 💜 💔'],
];

const line={fill:'none',stroke:'#3b2a08',strokeWidth:4.5,strokeLinecap:'round' as const,strokeLinejoin:'round' as const};
const dots=(size=4.5)=><><circle cx="66" cy="56" r={size} fill="#3b2a08"/><circle cx="94" cy="56" r={size} fill="#3b2a08"/></>;
const smile=<path d="M64 70q16 15 32 0" {...line}/>;
const open=<path d="M63 68h34q-2 20-17 20t-17-20z" fill="#7f1d1d" stroke="#3b2a08" strokeWidth="4" strokeLinejoin="round"/>;
const happyEyes=<path d="M59 58q7-9 14 0M87 58q7-9 14 0" {...line}/>;
const check=<g><circle cx="126" cy="88" r="17" fill="#16a34a"/><path d="M118 88l6 7 11-13" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round"/></g>;
const bolt=(x:number,y:number,size=1)=><path transform={`translate(${x} ${y}) scale(${size})`} d="M9 0L-8 20h9l-6 18L13 13H4z" fill="#f97316" stroke="#fff" strokeWidth="2" strokeLinejoin="round"/>;
const cup=<g><path d="M112 78h26v16q0 10-10 10h-6q-10 0-10-10z" fill="#fff" stroke="#7c4a1e" strokeWidth="4"/><path d="M138 83q11 0 9 8t-10 6" fill="none" stroke="#7c4a1e" strokeWidth="4"/><path d="M120 71q-4-6 0-12M130 71q-4-6 0-12" fill="none" stroke="#94a3b8" strokeWidth="3.5" strokeLinecap="round"/></g>;
const thumb=<path d="M113 82h9l5-15q8-1 7 8l-1 6h10q6 1 5 7l-3 13q-2 5-7 5h-25z" fill="#fbbf24" stroke="#92400e" strokeWidth="4" strokeLinejoin="round"/>;
const helmet=<g><path d="M42 45q2-34 38-34t38 34z" fill="#2563eb"/><path d="M73 12h14v30H73z" fill="#60a5fa"/><path d="M34 45h92" stroke="#1e3a8a" strokeWidth="8" strokeLinecap="round"/></g>;
// Cada figurinha: cor do texto, rosto da lâmpada e o que ela leva junto.
const ART:Record<string,[string,ReactNode,ReactNode?,string?]>={
 bomdia:['#ea580c',<>{happyEyes}{smile}</>,cup],
 valeu:['#16a34a',<>{happyEyes}{open}</>,thumb],
 fechado:['#2563eb',<><circle cx="66" cy="56" r="4.5" fill="#3b2a08"/><path d="M87 57q7-6 14 0" {...line}/>{smile}</>,<>{helmet}{thumb}</>],
 bora:['#dc2626',<>{dots()}<path d="M57 46l14 5M103 46l-14 5" {...line}/>{open}</>,<>{helmet}{bolt(134,58)}{bolt(24,58)}</>],
 resolvido:['#16a34a',<>{happyEyes}{smile}</>,check],
 kkkk:['#7c3aed',<><path d="M58 52l13 5-13 5M102 52l-13 5 13 5" {...line}/>{open}<path d="M50 62q-9 10-3 15 8 2 7-6zM110 62q9 10 3 15-8 2-7-6z" fill="#38bdf8"/></>],
 amei:['#db2777',<>{[66,94].map(x=><path key={x} transform={`translate(${x} 56)`} d="M0 9C-15-1-9-11 0-4 9-11 15-1 0 9z" fill="#e11d48"/>)}{open}</>,<path transform="translate(130 48) scale(1.5)" d="M0 9C-15-1-9-11 0-4 9-11 15-1 0 9z" fill="#e11d48"/>],
 parabens:['#c026d3',<>{happyEyes}{open}</>,<><path d="M80-2l20 32H60z" transform="translate(0 2)" fill="#c026d3"/><circle cx="80" cy="4" r="6" fill="#fde047"/>{[[24,40,'#2563eb'],[36,14,'#16a34a'],[128,18,'#dc2626'],[138,52,'#0ea5e9'],[22,78,'#f59e0b'],[136,86,'#16a34a']].map(([x,y,color])=><rect key={x+'-'+y} x={x} y={y} width="8" height="8" rx="2" transform={`rotate(25 ${x} ${y})`} fill={String(color)}/>)}</>],
 cafe:['#7c4a1e',<><path d="M59 55h14M87 55h14" {...line}/><path d="M70 74h20" {...line}/></>,cup],
 sono:['#4f46e5',<><path d="M59 55q7 7 14 0M87 55q7 7 14 0" {...line}/><circle cx="80" cy="75" r="5" fill="#3b2a08"/></>,<g fill="#4f46e5" fontWeight="800" fontFamily="Arial"><text x="118" y="54" fontSize="20">z</text><text x="128" y="36" fontSize="27">Z</text></g>,'#e9dfb0'],
 ops:['#ea580c',<>{dots(6)}<ellipse cx="80" cy="76" rx="7" ry="9" fill="#3b2a08"/></>,<path d="M121 34q-9 14 0 17 9-3 0-17z" fill="#38bdf8"/>],
 socorro:['#dc2626',<><circle cx="66" cy="54" r="9" fill="#fff" stroke="#3b2a08" strokeWidth="3.5"/><circle cx="94" cy="54" r="9" fill="#fff" stroke="#3b2a08" strokeWidth="3.5"/><circle cx="66" cy="54" r="3" fill="#3b2a08"/><circle cx="94" cy="54" r="3" fill="#3b2a08"/><ellipse cx="80" cy="79" rx="10" ry="12" fill="#7f1d1d" stroke="#3b2a08" strokeWidth="3.5"/></>,<>{bolt(130,22,.9)}{bolt(28,22,.9)}{bolt(138,68,.7)}{bolt(20,68,.7)}</>],
 choveu:['#0369a1',<>{dots()}<path d="M66 80q14-12 28 0" {...line}/></>,<><path d="M48 30q-15 0-15-12T48 6q8-13 24-8 16-8 26 6 20-1 20 13T104 30z" transform="translate(4 6)" fill="#94a3b8"/><path d="M30 50l-5 12M42 86l-5 12M126 46l-5 12M134 78l-5 12" stroke="#38bdf8" strokeWidth="5" strokeLinecap="round"/></>,'#f1e3a0'],
 urgente:['#dc2626',<>{dots()}<path d="M57 44l15 6M103 44l-15 6" {...line}/><path d="M66 78q14-10 28 0" {...line}/></>,<g><path d="M62 16q0-16 18-16t18 16z" transform="translate(0 6)" fill="#dc2626"/><path d="M56 24h48" stroke="#475569" strokeWidth="7" strokeLinecap="round"/><path d="M46 12l-14-6M114 12l14-6M42 28l-15 2M118 28l15 2" stroke="#ef4444" strokeWidth="5" strokeLinecap="round"/></g>],
 prazo:['#b45309',<>{dots()}<path d="M69 76h22" {...line}/></>,<g><circle cx="126" cy="84" r="20" fill="#fff" stroke="#b45309" strokeWidth="5"/><path d="M126 72v12l8 6" fill="none" stroke="#b45309" strokeWidth="4.5" strokeLinecap="round"/></g>],
 fui:['#0891b2',<><path d="M59 57q7-6 14 0" {...line}/><circle cx="94" cy="56" r="4.5" fill="#3b2a08"/>{smile}</>,<><path d="M114 88l18-22" stroke="#92400e" strokeWidth="6" strokeLinecap="round"/><g fill="#fbbf24" stroke="#92400e" strokeWidth="3.5"><circle cx="135" cy="62" r="10"/></g><path d="M147 44q7 5 7 14M118 42q-6 4-7 11" fill="none" stroke="#0891b2" strokeWidth="4.5" strokeLinecap="round"/></>],
};

/** Figurinha do sistema: a lâmpada com um rosto, um acessório e a frase embaixo. */
export function Sticker({id,size=150}:{id:string;size?:number}){
 const [color,face,extra,glass='#fde047']=ART[id]||ART.valeu;
 return <svg className="chat-sticker" viewBox="-4 -8 168 176" width={size} height={size} role="img" aria-label={'Figurinha: '+(STICKERS[id]||'')}>
  <path d="M80 18c-27 0-46 19-46 44 0 17 9 28 19 37 5 5 6 9 6 14h42c0-5 1-9 6-14 10-9 19-20 19-37 0-25-19-44-46-44z" fill={glass} stroke="#b7791f" strokeWidth="4"/>
  <path d="M50 44q6-12 18-16" fill="none" stroke="#fffbe6" strokeWidth="6" strokeLinecap="round"/>
  <path d="M60 112h40v9q0 8-8 8H68q-8 0-8-8z" fill="#94a3b8" stroke="#475569" strokeWidth="4"/><path d="M62 120h36" stroke="#475569" strokeWidth="4"/>
  <g fill="#fb923c" opacity=".55"><circle cx="54" cy="69" r="6"/><circle cx="106" cy="69" r="6"/></g>
  {face}{extra}
  <text x="80" y="156" textAnchor="middle" fontSize={(STICKERS[id]||'').length>10?21:26} fontWeight="800" fontFamily="'Trebuchet MS',Arial,sans-serif" fill={color} stroke="#fff" strokeWidth="7" strokeLinejoin="round" paintOrder="stroke">{STICKERS[id]}</text>
 </svg>;
}

const RECENT='planejamento.chat-emojis';
function recentEmojis():string[]{try{const list=JSON.parse(localStorage.getItem(RECENT)||'[]');return Array.isArray(list)?list.filter(item=>typeof item==='string').slice(0,16):[]}catch{return []}}

/** Painel do botão da carinha: emojis entram no texto; figurinha vai direto para a conversa. */
export default function ChatPicker({onEmoji,onSticker,onClose}:{onEmoji:(emoji:string)=>void;onSticker:(id:string)=>void;onClose:()=>void}){
 const [tab,setTab]=useState<'emoji'|'sticker'>('emoji');
 // A lista de recentes não muda de lugar enquanto o painel está aberto.
 const [recent]=useState(recentEmojis);
 const panel=useRef<HTMLDivElement>(null),close=useRef(onClose);
 close.current=onClose;
 useEffect(()=>{
  const outside=(event:PointerEvent)=>{const target=event.target as Element;if(!panel.current?.contains(target)&&!target.closest('.chat-smile'))close.current()};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape')close.current()};
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape)};
 },[]);
 function pick(emoji:string){
  try{localStorage.setItem(RECENT,JSON.stringify([emoji,...recentEmojis().filter(item=>item!==emoji)].slice(0,16)))}catch{/* sem armazenamento, só não lembra */}
  onEmoji(emoji);
 }
 const groups:[string,string[]][]=[...(recent.length?[['Usados há pouco',recent] as [string,string[]]]:[]),...EMOJIS.map(([name,list])=>[name,list.split(' ')] as [string,string[]])];
 return <div ref={panel} className="chat-picker" role="dialog" aria-label="Emojis e figurinhas">
  <div className="chat-picker-tabs" role="tablist">{([['emoji','Emojis'],['sticker','Figurinhas']] as const).map(([value,label])=><button key={value} type="button" role="tab" aria-selected={tab===value} onClick={()=>setTab(value)}>{label}</button>)}</div>
  {tab==='emoji'?<div className="chat-picker-body">{groups.map(([name,list])=><section key={name}><h4>{name}</h4><div className="chat-emojis">{list.map(emoji=><button key={emoji} type="button" aria-label={'Emoji '+emoji} onClick={()=>pick(emoji)}>{emoji}</button>)}</div></section>)}</div>
  :<div className="chat-picker-body chat-stickers">{Object.keys(STICKERS).map(id=><button key={id} type="button" title={STICKERS[id]} aria-label={'Enviar figurinha '+STICKERS[id]} onClick={()=>onSticker(id)}><Sticker id={id} size={92}/></button>)}</div>}
 </div>;
}
