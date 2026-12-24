import {useEffect, useState} from 'react';

const pauseKey = 'planejamento.login.paused';
const reducedMotion = '(prefers-reduced-motion: reduce)';

function initiallyPaused() {
  if (window.matchMedia(reducedMotion).matches) return true;
  try { return localStorage.getItem(pauseKey) === '1'; }
  catch { return false; }
}

export function useNetworkMotion() {
  const [paused, setPaused] = useState(initiallyPaused);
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

  return {paused, changeMotion};
}
