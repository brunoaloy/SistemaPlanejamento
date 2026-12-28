import { useState } from 'react';
import { EyeOff, Eye } from 'lucide-react';
import { profileNames } from './permissions';

export function PasswordField({
  icon,
  label,
  value,
  onChange,
  autoComplete = 'new-password',
  placeholder,
  minLength = 12,
  required = true,
  onBlur,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  minLength?: number;
  required?: boolean;
  onBlur?: () => void;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <label className="password-field">
      <span>{label}</span>
      <div className="password-field-control">
        {icon}
        <input
          required={required}
          minLength={minLength}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={e => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="password-visibility-toggle"
          onClick={() => setVisible(v => !v)}
          aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
          aria-pressed={visible}
          title={visible ? 'Ocultar senha' : 'Mostrar senha'}
        >
          {visible ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </label>
  );
}
export function ProfileOptions() {
  return (
    <>
      {Object.entries(profileNames).map(([value, label]) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </>
  );
}
