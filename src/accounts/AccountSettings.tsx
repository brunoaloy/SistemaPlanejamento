import { type AuthUser } from './permissions';
import { useState } from 'react';
import { PasswordField } from './AccountFields';

export function AccountSettings({
  user,
  onLogout,
  onNotice,
}: {
  user: AuthUser;
  onLogout: () => void;
  onNotice: (s: string) => void;
}) {
  const [current, setCurrent] = useState(''),
    [next, setNext] = useState(''),
    [confirm, setConfirm] = useState(''),
    [busy, setBusy] = useState(false);
  async function changePassword(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_password: current, new_password: next, confirm_password: confirm }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao alterar senha.');
      setCurrent('');
      setNext('');
      setConfirm('');
      onNotice('Senha alterada com sucesso. As outras sessões foram encerradas.');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao alterar senha.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel account-settings">
      <div className="panelhead">
        <div>
          <p>Identidade usada automaticamente nos registros e históricos do sistema.</p>
        </div>
      </div>
      <div className="account-card">
        <b>{user.display_name}</b>
        <span>Login: {user.username}</span>
        <span>
          Perfil:{' '}
          {user.is_primary
            ? 'Administrador principal'
            : user.role === 'admin'
              ? 'Administrador'
              : 'Usuário comum'}
        </span>
      </div>
      <form className="password-form" onSubmit={changePassword}>
        <h3>Alterar minha senha</h3>
        <PasswordField
          label="Senha atual"
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
          minLength={0}
        />
        <PasswordField
          label="Nova senha"
          value={next}
          onChange={setNext}
          placeholder="Mínimo de 12 caracteres"
        />
        <PasswordField label="Confirmar nova senha" value={confirm} onChange={setConfirm} />
        <button className="primary" disabled={busy}>
          {busy ? 'Salvando...' : 'Alterar senha'}
        </button>
      </form>
      <div className="logout-row">
        <span>Encerre sua sessão ao terminar de usar um computador compartilhado.</span>
        <button className="danger" onClick={onLogout}>
          Sair do sistema
        </button>
      </div>
    </section>
  );
}
