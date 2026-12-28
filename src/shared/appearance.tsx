import { useAccountPreference } from '../accountPreferences';

export type ThemePreference = 'system' | 'light' | 'dark';
export type TableDensity = 'comfortable' | 'compact';

export function useAppearancePreference<T extends string>(
  key: string,
  fallback: T,
  allowed: readonly T[],
  accountId?: number | null
) {
  return useAccountPreference(
    key,
    fallback,
    (value): value is T => typeof value === 'string' && allowed.includes(value as T),
    accountId
  );
}

export function ThemeSelect({
  value,
  onChange,
}: {
  value: ThemePreference;
  onChange: (value: ThemePreference) => void;
}) {
  return (
    <label className="appearance-control">
      Tema
      <select value={value} onChange={event => onChange(event.target.value as ThemePreference)}>
        <option value="system">Seguir o sistema</option>
        <option value="light">Claro</option>
        <option value="dark">Escuro</option>
      </select>
    </label>
  );
}
