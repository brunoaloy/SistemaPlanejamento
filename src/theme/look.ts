// Aparência escolhida por conta: gera as cores do sistema a partir de uma cor principal, sempre com contraste de leitura.
import type { ThemePreference } from '../shared/appearance';

export type Look = {
  accent: string;
  side: 'dark' | 'light' | 'color';
  tint: 'neutral' | 'soft' | 'strong';
  font: 'inter' | 'segoe' | 'verdana' | 'trebuchet' | 'calibri';
  size: 'small' | 'normal' | 'large' | 'larger';
  corner: 'square' | 'normal' | 'round';
  contrast: boolean;
};

/** Sem cor escolhida, o sistema fica com o visual original. */
export const DEFAULT_LOOK: Look = {
  accent: '', side: 'light', tint: 'soft', font: 'inter', size: 'normal', corner: 'normal', contrast: false,
};
export const DEFAULT_ACCENT = '#235fdd';

/** `fit` iguala o tamanho aparente das letras: Verdana é larga e Calibri é miúda. */
export const FONTS: Record<Look['font'], { name: string; stack: string; fit?: number }> = {
  inter: { name: 'Inter', stack: '"Inter Variable", system-ui, sans-serif' },
  segoe: { name: 'Segoe UI', stack: '"Segoe UI", system-ui, Roboto, sans-serif' },
  verdana: { name: 'Verdana', stack: 'Verdana, "DejaVu Sans", Geneva, sans-serif', fit: 0.92 },
  trebuchet: { name: 'Trebuchet', stack: '"Trebuchet MS", "Fira Sans", sans-serif' },
  calibri: { name: 'Calibri', stack: 'Calibri, Carlito, "Segoe UI", sans-serif', fit: 1.07 },
};
const SIZES: Record<Look['size'], number> = { small: 0.93, normal: 1, large: 1.07, larger: 1.14 };
const CORNERS: Record<Look['corner'], number> = { square: 0.3, normal: 1, round: 1.5 };
const CHOICES: { [K in keyof Look]?: readonly string[] } = {
  side: ['dark', 'light', 'color'], tint: ['neutral', 'soft', 'strong'], font: Object.keys(FONTS),
  size: Object.keys(SIZES), corner: Object.keys(CORNERS),
};

type Colors = Pick<Look, 'accent' | 'side' | 'tint' | 'contrast'>;
export const PRESETS: { name: string; look: Colors }[] = [
  { name: 'Padrão', look: { accent: '', side: 'light', tint: 'soft', contrast: false } },
  { name: 'Oceano', look: { accent: '#0b7a8c', side: 'dark', tint: 'soft', contrast: false } },
  { name: 'Floresta', look: { accent: '#2f7a45', side: 'color', tint: 'soft', contrast: false } },
  { name: 'Terra', look: { accent: '#a8512a', side: 'light', tint: 'strong', contrast: false } },
  { name: 'Vinho', look: { accent: '#9c2f52', side: 'color', tint: 'soft', contrast: false } },
  { name: 'Violeta', look: { accent: '#6b48c8', side: 'dark', tint: 'strong', contrast: false } },
  { name: 'Grafite', look: { accent: '#4d5661', side: 'light', tint: 'neutral', contrast: false } },
  { name: 'Alto contraste', look: { accent: '#0b4bd1', side: 'dark', tint: 'neutral', contrast: true } },
];
export const samePreset = (look: Look, colors: Colors) =>
  (Object.keys(colors) as (keyof Colors)[]).every((key) => look[key] === colors[key]);

/** Aceita só valores conhecidos; o que faltar ou vier errado volta ao padrão. */
export function readLook(value: unknown): Look {
  const source = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const look: Record<string, unknown> = { ...DEFAULT_LOOK };
  for (const [key, options] of Object.entries(CHOICES))
    if (options!.includes(source[key] as string)) look[key] = source[key];
  if (typeof source.accent === 'string' && /^#[0-9a-f]{6}$/i.test(source.accent)) look.accent = source.accent.toLowerCase();
  look.contrast = source.contrast === true;
  return look as Look;
}

// Cores em OKLCH: a mesma claridade parece igual em qualquer matiz.
type Lch = [number, number, number];
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const channels = (hex: string) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255));

export function toLch(hex: string): Lch {
  const [r, g, b] = channels(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(a, y), Math.atan2(y, a)];
}

export function toHex([light, chroma, hue]: Lch): string {
  // Fora do que a tela mostra, reduz só a saturação.
  for (let c = chroma; ; c = c < 0.002 ? 0 : c * 0.94) {
    const a = c * Math.cos(hue), y = c * Math.sin(hue);
    const l = (light + 0.3963377774 * a + 0.2158037573 * y) ** 3;
    const m = (light - 0.1055613458 * a - 0.0638541728 * y) ** 3;
    const s = (light - 0.0894841775 * a - 1.291485548 * y) ** 3;
    const rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
    if (c === 0 || rgb.every((v) => v >= -0.0005 && v <= 1.0005))
      return '#' + rgb.map((v) => {
        const n = Math.min(1, Math.max(0, v));
        const out = n <= 0.0031308 ? n * 12.92 : 1.055 * n ** (1 / 2.4) - 0.055;
        return Math.round(out * 255).toString(16).padStart(2, '0');
      }).join('');
  }
}

export function contrast(one: string, two: string) {
  const [a, b] = [one, two].map((hex) => {
    const [r, g, blue] = channels(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * blue + 0.05;
  });
  return Math.max(a, b) / Math.min(a, b);
}

/** Escurece ou clareia até a cor ser legível sobre todos os fundos. */
function readable([light, chroma, hue]: Lch, backgrounds: string[], ratio: number, step: 1 | -1) {
  for (let l = light; ; l += step * 0.01) {
    const hex = toHex([Math.min(1, Math.max(0, l)), chroma, hue]);
    if (l <= 0 || l >= 1 || backgrounds.every((bg) => contrast(hex, bg) >= ratio)) return hex;
  }
}

const TINT = { neutral: 0, soft: 1, strong: 2.4 };
export type Palette = { main: Record<string, string>; side: Record<string, string>; scene: string; landscape: Record<string, string> };

export function palette(look: Colors, dark: boolean): Palette {
  const [accentLight, accentChroma, hue] = toLch(look.accent || DEFAULT_ACCENT);
  // Uma cor principal cinza mantém tudo cinza.
  const vivid = Math.min(1, accentChroma / 0.09), tint = TINT[look.tint] * vivid, strong = look.contrast;
  const tone = (l: number, c: number) => toHex([l, c, hue]);
  const main: Record<string, string> = {};
  const brand = (limit: number) => readable([Math.min(accentLight, limit), accentChroma, hue], ['#ffffff'], strong ? 7 : 4.6, -1);
  if (dark) {
    main['--page-background'] = tone(strong ? 0.13 : 0.195, 0.012 * tint);
    main['--surface'] = tone(strong ? 0.18 : 0.25, 0.015 * tint);
    main['--surface-muted'] = tone(strong ? 0.23 : 0.29, 0.017 * tint);
    main['--surface-hover'] = tone(strong ? 0.29 : 0.34, 0.02 * tint + 0.012 * vivid);
    main['--row-stripe'] = tone(strong ? 0.205 : 0.27, 0.015 * tint);
    main['--border'] = tone(strong ? 0.62 : 0.42, 0.018 * tint);
    main['--text'] = tone(strong ? 1 : 0.965, 0.004 * vivid);
    main['--muted'] = tone(strong ? 0.92 : 0.82, 0.014 * vivid);
    main['--info-bg'] = tone(0.36, Math.min(accentChroma, 0.07));
    main['--brand'] = brand(0.54);
  } else {
    main['--page-background'] = tone(strong ? 1 : 0.972 - 0.004 * tint, 0.005 * tint);
    main['--surface'] = tone(look.tint === 'strong' ? 0.994 : 1, look.tint === 'strong' ? 0.004 * vivid : 0);
    main['--surface-muted'] = tone(0.975, 0.004 * tint);
    main['--surface-hover'] = tone(0.955, 0.005 * tint + 0.012 * vivid);
    main['--row-stripe'] = tone(0.985, 0.003 * tint);
    main['--border'] = tone(strong ? 0.55 : 0.905, 0.008 * tint);
    main['--text'] = tone(strong ? 0.13 : 0.275, 0.035 * vivid);
    main['--muted'] = tone(strong ? 0.34 : 0.475, 0.03 * vivid);
    main['--info-bg'] = tone(0.94, Math.min(accentChroma, 0.035));
    main['--brand'] = brand(0.62);
  }
  const step = dark ? 1 : -1, ratio = strong ? 7 : 4.9;
  const grounds = ['--page-background', '--surface', '--surface-muted', '--surface-hover', '--info-bg'].map((key) => main[key]);
  main['--accent-text'] = readable([dark ? 0.78 : Math.min(accentLight, 0.56), Math.min(accentChroma, dark ? 0.1 : 0.2), hue], grounds, ratio, step);
  main['--info-text'] = readable([dark ? 0.86 : 0.46, Math.min(accentChroma, dark ? 0.06 : 0.17), hue], grounds, strong ? 7 : 5.5, step);
  const [brandLight, brandChroma] = toLch(main['--brand']);
  main['--brand-strong'] = toHex([brandLight - 0.06, brandChroma, hue]);
  main['--focus-ring'] = main['--accent-text'];
  main['--band'] = main['--panel-soft'] = main['--info-bg'];
  main['--track'] = tone(dark ? 0.44 : 0.885, 0.008 * tint);
  main['--chart'] = readable([dark ? 0.66 : Math.min(accentLight, 0.62), accentChroma, hue], [main['--surface']], 3.2, step);

  const scene = tone(strong ? 0.16 : 0.27, Math.min(accentChroma, 0.065));
  // Paisagem do topo nos mesmos tons, do céu ao morro da frente.
  const paint = (l: number, c: number) => tone(l, Math.min(accentChroma, c));
  const landscape = {
    '--network-sky': paint(0.24, 0.06), '--network-horizon': paint(0.44, 0.08), '--scene-far': paint(0.44, 0.05),
    '--scene-mid': paint(0.35, 0.05), '--scene-town': paint(0.27, 0.05), '--scene-near': paint(0.22, 0.045), '--scene-wire': paint(0.84, 0.07),
  };

  // Menu claro acompanha as telas, como no visual original; os outros têm fundo próprio.
  if (look.side === 'light') return { main, side: main, scene, landscape };
  const base = look.side === 'color' ? (dark ? 0.31 : 0.38) : strong ? 0.12 : dark ? 0.165 : 0.24;
  const depth = Math.min(accentChroma, look.side === 'color' ? 0.1 : 0.05);
  const side: Record<string, string> = {
    '--surface': tone(base, depth), '--surface-muted': tone(base + 0.04, depth), '--surface-hover': tone(base + 0.09, depth * 1.1),
    '--border': tone(strong ? 0.62 : base + 0.13, depth), '--text': '#ffffff', '--info-bg': tone(base + 0.15, Math.min(accentChroma, 0.1)),
  };
  const sideGrounds = ['--surface', '--surface-muted', '--surface-hover', '--info-bg'].map((key) => side[key]);
  side['--muted'] = readable([0.88, 0.025 * vivid, hue], sideGrounds, strong ? 7 : 4.8, 1);
  side['--accent-text'] = readable([0.86, Math.min(accentChroma, 0.07), hue], sideGrounds, strong ? 7 : 4.8, 1);
  side['--info-text'] = '#ffffff';
  side['--focus-ring'] = side['--accent-text'];
  return { main, side, scene, landscape };
}

const block = (values: Record<string, string>) => Object.entries(values).map(([key, value]) => `${key}:${value}`).join(';');

/** CSS da escolha. Vazio quando a pessoa mantém o visual original. */
export function lookCss(look: Look, dark: boolean) {
  const root = ':root:root[data-look]';
  const rules: string[] = [];
  const general: Record<string, string> = {};
  if (look.font !== 'inter') general['--app-font'] = FONTS[look.font].stack;
  const size = Number((SIZES[look.size] * (FONTS[look.font].fit || 1)).toFixed(3));
  if (size !== 1) general['--fs'] = String(size);
  if (look.corner !== 'normal') general['--canto'] = String(CORNERS[look.corner]);
  if (Object.keys(general).length) rules.push(`${root}{${block(general)}}`);
  // No celular, campo com letra menor que 16px faz o iPhone dar zoom sozinho ao tocar.
  if (size < 1) rules.push(`@media (max-width:640px){${root} .shell :is(input,select,textarea){font-size:16px}}`);
  if (!samePreset(look, PRESETS[0].look)) {
    const { main, side, scene, landscape } = palette(look, dark);
    rules.push(
      `${root},${root} .shell{${block({ ...main, '--scene': scene, '--institutional-blue': main['--brand'] })}}`,
      `${root} .shell .skyline-frame{${block(landscape)}}`,
      `${root} .shell .week-board{--wb-teal:var(--accent-text);--wb-dot:var(--info-bg)}`
    );
    if (look.side !== 'light') rules.push(`${root} .shell :is(.rail,.tabbar){${block(side)}}`);
  }
  return rules.join('\n');
}

export function applyLook(look: Look, dark: boolean) {
  const css = lookCss(look, dark);
  let sheet = document.getElementById('look') as HTMLStyleElement | null;
  if (!css) {
    sheet?.remove();
    delete document.documentElement.dataset.look;
    return;
  }
  if (!sheet) {
    sheet = document.createElement('style');
    sheet.id = 'look';
    document.head.append(sheet);
  }
  if (sheet.textContent !== css) sheet.textContent = css;
  document.documentElement.dataset.look = '';
}

export type SavedAppearance = Look & { mode: ThemePreference };
