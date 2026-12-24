import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Moon, Pause, Play, RotateCcw, Sun} from 'lucide-react';
import NetworkScene from './NetworkScene';

const pauseKey = 'planejamento.login.paused';
const reducedMotion = '(prefers-reduced-motion: reduce)';

function initiallyPaused() {
  if (window.matchMedia(reducedMotion).matches) return true;
  try { return localStorage.getItem(pauseKey) === '1'; }
  catch { return false; }
}

export default function NetworkLogin({children, themeControl}: {children: ReactNode; themeControl: ReactNode}) {
  const [paused, setPaused] = useState(initiallyPaused);
  const screen = useRef<HTMLDivElement>(null);
  const motionLabel = paused ? 'Reproduzir animação' : 'Pausar animação';

  useEffect(() => {
    const preference = window.matchMedia(reducedMotion);
    const follow = () => setPaused(initiallyPaused());
    preference.addEventListener('change', follow);
    return () => preference.removeEventListener('change', follow);
  }, []);

  function changeMotion(stop: boolean) {
    setPaused(stop);
    try { localStorage.setItem(pauseKey, stop ? '1' : '0'); }
    catch { /* A escolha vale só nesta tela quando o armazenamento está desativado. */ }
  }

  function replay() {
    changeMotion(false);
    // Reinicia apenas os efeitos visuais, sem remontar os campos do formulário.
    for (const animation of screen.current?.getAnimations({subtree:true}) ?? []) {
      if (animation instanceof CSSAnimation && animation.animationName.startsWith('network-')) {
        animation.currentTime = 0;
      }
    }
  }

  return <div className="network-login" ref={screen} data-paused={paused}>
    <NetworkScene/>
    <div className="network-top">
      <div className="network-identity">
        <img src="/planejamento.ico" alt="" width={38} height={38}/>
        <span>Sistema de Planejamento</span>
      </div>
      <div className="network-tools">
        <button type="button" aria-label="Repetir animação" title="Repetir animação" onClick={replay}>
          <RotateCcw size={18}/>
        </button>
        <button type="button" aria-label={motionLabel} title={motionLabel} onClick={() => changeMotion(!paused)}>
          {paused ? <Play size={18}/> : <Pause size={18}/>}
        </button>
        <div className="network-theme" title="Tema">
          <Sun size={20} aria-hidden="true"/><Moon size={19} aria-hidden="true"/>
          {themeControl}
        </div>
      </div>
    </div>
    <main className="network-access">{children}</main>
    <footer className="network-footer">
      <span>Desenvolvido por Gilmar Armichi e Bruno Aloy</span><span>V1.3.0</span>
    </footer>
  </div>;
}
