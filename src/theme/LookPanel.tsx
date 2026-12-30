import { Check, RotateCcw, X } from 'lucide-react';
import { useEffect, useRef, type CSSProperties } from 'react';
import type { ThemePreference } from '../shared/appearance';
import { DEFAULT_ACCENT, DEFAULT_LOOK, FONTS, palette, PRESETS, samePreset, type Look } from './look';
import type { useLook } from './useLook';
import './lookPanel.css';

const ACCENTS = [
  ['#235fdd', 'Azul'], ['#0b7a8c', 'Petróleo'], ['#2f7a45', 'Verde'], ['#8a6d00', 'Mostarda'], ['#b4540f', 'Laranja'],
  ['#b3323a', 'Vermelho'], ['#b03074', 'Rosa'], ['#6b48c8', 'Violeta'], ['#4d5661', 'Grafite'],
];
const ORIGINAL = {
  light: { page: '#f2f5fa', surface: '#fff', border: '#dae3ef', text: '#152944', brand: '#235fdd', side: '#fff', mark: '#d3e2ff' },
  dark: { page: '#0c1627', surface: '#14233a', border: '#30435e', text: '#f0f6ff', brand: '#2961c9', side: '#14233a', mark: '#2c5287' },
};

function Options<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: [T, string, CSSProperties?][]; onChange: (value: T) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="look-options">
        {options.map(([key, name, style]) => (
          <button key={key} type="button" style={style} aria-pressed={value === key} onClick={() => onChange(key)}>{name}</button>
        ))}
      </div>
    </fieldset>
  );
}

function Preview({ look, dark }: { look: Look; dark: boolean }) {
  const made = !samePreset(look, PRESETS[0].look) && palette(look, dark);
  const c = made
    ? { page: made.main['--page-background'], surface: made.main['--surface'], border: made.main['--border'], text: made.main['--text'],
        brand: made.main['--brand'], side: made.side['--surface'], mark: made.side['--info-bg'] }
    : ORIGINAL[dark ? 'dark' : 'light'];
  return (
    <svg viewBox="0 0 120 62" aria-hidden="true">
      <rect width="120" height="62" fill={c.page} />
      <rect width="22" height="62" fill={c.side} />
      <rect x="4" y="16" width="14" height="8" rx="2" fill={c.mark} />
      <rect x="29" y="7" width="40" height="5" rx="2" fill={c.text} />
      <rect x="94" y="6" width="19" height="8" rx="3" fill={c.brand} />
      <rect x="29.5" y="20.5" width="83" height="34" rx="3" fill={c.surface} stroke={c.border} />
      <rect x="35" y="27" width="46" height="4" rx="2" fill={c.text} opacity=".75" />
      <rect x="35" y="36" width="70" height="4" rx="2" fill={c.brand} opacity=".35" />
      <rect x="35" y="36" width="44" height="4" rx="2" fill={c.brand} />
      <rect x="35" y="45" width="30" height="4" rx="2" fill={c.text} opacity=".4" />
    </svg>
  );
}

export function LookPanel({ state, onClose }: { state: ReturnType<typeof useLook>; onClose: () => void }) {
  const { look, mode, saving, change } = state;
  const panel = useRef<HTMLElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (event: KeyboardEvent) => event.key === 'Escape' && close.current();
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('keydown', key);
      before?.focus?.();
    };
  }, []);
  const dark = document.documentElement.dataset.theme === 'dark';
  const accent = look.accent || DEFAULT_ACCENT;
  const custom = !ACCENTS.some(([hex]) => hex === accent);
  const original = JSON.stringify(look) === JSON.stringify(DEFAULT_LOOK) && mode === 'system';
  return (
    <aside className="look-panel" role="dialog" aria-label="Aparência" tabIndex={-1} ref={panel}>
      <div className="look-head">
        <div><h2>Aparência</h2><p>Só muda para você. A tela já mostra o resultado.</p></div>
        <button type="button" aria-label="Fechar aparência" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="look-body">
        <fieldset>
          <legend>Temas prontos</legend>
          <div className="look-presets">
            {PRESETS.map((preset) => (
              <button key={preset.name} type="button" aria-pressed={samePreset(look, preset.look)} onClick={() => change(preset.look)}>
                <Preview look={{ ...look, ...preset.look }} dark={dark} />
                <span>{preset.name}{samePreset(look, preset.look) && <Check size={15} aria-hidden="true" />}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <Options<ThemePreference> label="Claro ou escuro" value={mode} onChange={(value) => change({ mode: value })}
          options={[['system', 'Automático'], ['light', 'Claro'], ['dark', 'Escuro']]} />
        <fieldset>
          <legend>Cor principal</legend>
          <div className="look-accents">
            {ACCENTS.map(([hex, name]) => (
              <button key={hex} type="button" title={name} aria-label={name} aria-pressed={accent === hex}
                style={{ '--dot': hex } as CSSProperties} onClick={() => change({ accent: hex })}>
                {accent === hex && <Check size={16} aria-hidden="true" />}
              </button>
            ))}
            <label data-on={custom} title="Escolher outra cor">
              <input type="color" value={accent} onChange={(event) => change({ accent: event.target.value })} />
              Outra
            </label>
          </div>
        </fieldset>
        <Options label="Menu lateral" value={look.side} onChange={(side) => change({ side })}
          options={[['dark', 'Escuro'], ['light', 'Claro'], ['color', 'Colorido']]} />
        <Options label="Fundo das telas" value={look.tint} onChange={(tint) => change({ tint })}
          options={[['neutral', 'Neutro'], ['soft', 'Suave'], ['strong', 'Colorido']]} />
        <Options label="Letra" value={look.font} onChange={(font) => change({ font })}
          options={(Object.keys(FONTS) as Look['font'][]).map((key) => [key, FONTS[key].name, { fontFamily: FONTS[key].stack }])} />
        <Options label="Tamanho do texto" value={look.size} onChange={(size) => change({ size })}
          options={[['small', 'Pequeno'], ['normal', 'Normal'], ['large', 'Grande'], ['larger', 'Maior']]} />
        <Options label="Cantos" value={look.corner} onChange={(corner) => change({ corner })}
          options={[['square', 'Retos'], ['normal', 'Padrão'], ['round', 'Redondos']]} />
        <label className="look-check">
          <input type="checkbox" checked={look.contrast} onChange={(event) => change({ contrast: event.target.checked })} />
          <span>Reforçar contraste<small>Textos e linhas mais marcados</small></span>
        </label>
        <p className="look-note">As cores que têm significado não mudam: verde de executado, amarelo de atenção e vermelho de desligamento.</p>
      </div>
      <div className="look-foot">
        <span role="status">
          {saving === 'saving' ? 'Salvando...' : saving === 'saved' ? 'Salvo na sua conta' : saving === 'local' ? 'Sem conexão: salvo só neste aparelho' : ''}
        </span>
        <button type="button" disabled={original} onClick={() => change({ ...DEFAULT_LOOK, mode: 'system' })}>
          <RotateCcw size={15} aria-hidden="true" /> Voltar ao padrão
        </button>
      </div>
    </aside>
  );
}
