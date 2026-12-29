import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';

// Ponto da tela (abas, filtros, página, rolagem) guardado ao recarregar, para a pessoa voltar onde parou.
const KEY = 'planejamento.ponto',
  LIFE = 10 * 60000;
type Scroll = { path: string; top: number; left: number };
type Point = { at: number; user: number; values: Record<string, unknown>; scroll: Scroll[] };

function read(): Point | null {
  try {
    const point = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
    return point && Date.now() - point.at < LIFE && point.values && Array.isArray(point.scroll) ? point : null;
  } catch {
    return null;
  }
}
let point = typeof sessionStorage === 'undefined' ? null : read();
const live = new Map<string, unknown>();

/** Outra conta no mesmo navegador não recebe o ponto de quem saiu. */
export function claimPoint(user: number) {
  if (point && point.user !== user) point = null;
}
export function keptValue<T>(key: string): T | undefined {
  return point?.values[key] as T | undefined;
}
/** Igual ao useState, mas volta com o mesmo valor depois que a página se atualiza. */
export function useKept<T>(key: string, initial: T | (() => T)): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    const kept = keptValue<T>(key);
    return kept !== undefined ? kept : typeof initial === 'function' ? (initial as () => T)() : initial;
  });
  useKeep(key, value);
  return [value, setValue];
}
/** Efeito que ignora a primeira abertura e roda só quando algo muda de fato. */
export function useChange(effect: () => void, deps: unknown[]) {
  const last = useRef(deps);
  useEffect(() => {
    if (deps.every((value, index) => Object.is(value, last.current[index]))) return;
    last.current = deps;
    effect();
  }, deps);
}
/** Só guarda; quem usa decide como restaurar. */
export function useKeep(key: string, value: unknown) {
  useEffect(() => {
    if (key) live.set(key, value);
  });
  useEffect(() => {
    // Vale só para a primeira abertura: voltar à tela mais tarde começa do padrão, como sempre.
    if (point) delete point.values[key];
    return () => {
      live.delete(key);
    };
  }, [key]);
}

function pathOf(element: Element) {
  const steps: string[] = [];
  for (let node: Element | null = element; node && node !== document.body; node = node.parentElement) {
    const siblings = node.parentElement ? [...node.parentElement.children] : [];
    steps.unshift(`${node.tagName.toLowerCase()}:nth-child(${siblings.indexOf(node) + 1})`);
  }
  return ['body', ...steps].join('>');
}
export function savePoint(user: number) {
  const scroll: Scroll[] = [{ path: '', top: window.scrollY, left: window.scrollX }];
  document.querySelectorAll('.shell *').forEach(node => {
    if (node.scrollTop > 0 || node.scrollLeft > 0)
      scroll.push({ path: pathOf(node), top: node.scrollTop, left: node.scrollLeft });
  });
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ at: Date.now(), user, values: Object.fromEntries(live), scroll: scroll.slice(0, 30) }),
    );
  } catch {
    /* armazenamento indisponível */
  }
}
/** Rola de volta conforme os dados chegam; para assim que a pessoa mexe na tela. */
export function restoreScroll() {
  let waiting = (point?.scroll || []).filter(item => item.top > 0 || item.left > 0);
  if (!waiting.length) return () => {};
  const started = Date.now();
  const stop = () => {
    window.clearInterval(timer);
    ['wheel', 'pointerdown', 'keydown', 'touchstart'].forEach(name => window.removeEventListener(name, stop, true));
  };
  const timer = window.setInterval(() => {
    waiting = waiting.filter(item => {
      const node = item.path ? document.querySelector(item.path) : document.scrollingElement;
      if (!node) return true;
      if (node.scrollHeight - node.clientHeight < item.top - 2 || node.scrollWidth - node.clientWidth < item.left - 2)
        return true;
      node.scrollTo({ top: item.top, left: item.left, behavior: 'instant' });
      return false;
    });
    if (!waiting.length || Date.now() - started > 12000) stop();
  }, 200);
  ['wheel', 'pointerdown', 'keydown', 'touchstart'].forEach(name =>
    window.addEventListener(name, stop, { capture: true, passive: true }),
  );
  return stop;
}
