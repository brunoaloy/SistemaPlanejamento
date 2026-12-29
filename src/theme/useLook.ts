import { useEffect, useRef, useState } from 'react';
import { useAccountPreference } from '../accountPreferences';
import { useAppearancePreference, type ThemePreference } from '../shared/appearance';
import { applyLook, DEFAULT_LOOK, readLook, type Look } from './look';

const MODES = ['system', 'light', 'dark'] as const;
const anyValue = (value: unknown): value is unknown => true;

/** Aparência da conta: aplica na hora, guarda no servidor e deixa uma cópia neste aparelho para abrir sem piscar. */
export function useLook(accountId: number | null) {
  const [mode, setMode] = useAppearancePreference<ThemePreference>('planejamento.theme', 'system', MODES, accountId);
  const [stored, setStored] = useAccountPreference<unknown>('planejamento.look', DEFAULT_LOOK, anyValue, accountId);
  const [saving, setSaving] = useState<'idle' | 'saving' | 'saved' | 'local'>('idle');
  const look = readLook(stored), signature = JSON.stringify(look);
  const timer = useRef(0), touched = useRef(false);

  useEffect(() => {
    const system = window.matchMedia('(prefers-color-scheme: dark)');
    const update = () => {
      const dark = mode === 'system' ? system.matches : mode === 'dark';
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
      applyLook(JSON.parse(signature) as Look, dark);
    };
    update();
    system.addEventListener('change', update);
    return () => system.removeEventListener('change', update);
  }, [mode, signature]);

  useEffect(() => {
    touched.current = false;
    setSaving('idle');
    if (!accountId) return;
    const controller = new AbortController();
    fetch('/api/account/appearance', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        // Quem já mexeu enquanto a resposta vinha fica com a escolha nova.
        if (!data?.appearance || touched.current) return;
        setStored(readLook(data.appearance));
        if (MODES.includes(data.appearance.mode)) setMode(data.appearance.mode);
      })
      .catch(() => {});
    return () => {
      controller.abort();
      window.clearTimeout(timer.current);
    };
  }, [accountId]);

  function change(next: Partial<Look & { mode: ThemePreference }>) {
    const { mode: nextMode = mode, ...rest } = next;
    const value = readLook({ ...look, ...rest });
    setStored(value);
    setMode(nextMode);
    if (!accountId) return;
    touched.current = true;
    setSaving('saving');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      fetch('/api/account/appearance', {
        method: 'POST', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...value, mode: nextMode }),
      })
        .then((r) => setSaving(r.ok ? 'saved' : 'local'))
        .catch(() => setSaving('local'));
    }, 500);
  }
  return { look, mode, saving, change };
}
