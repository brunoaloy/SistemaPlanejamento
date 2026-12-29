import { Camera, CheckCircle2, MinusCircle, Palette } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { saveAvatar } from '../shared/avatar';
import { accountAbilities, profileNames, sectionLabel, type AuthUser } from './permissions';
import './profile.css';
import { PasswordField } from './AccountFields';

export function ProfilePage({
  user,
  screens,
  onPhoto,
  onLogout,
  onAppearance,
  onNotice,
}: {
  user: AuthUser;
  screens: { label: string; names: string[] }[];
  onPhoto: (version: number) => void;
  onLogout: () => void;
  onAppearance: () => void;
  onNotice: (s: string) => void;
}) {
  const [current, setCurrent] = useState(''),
    [next, setNext] = useState(''),
    [confirm, setConfirm] = useState(''),
    [busy, setBusy] = useState(false);
  const [details, setDetails] = useState<{ created_at: string; sessions: number } | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/account/profile', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then(setDetails)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  async function changePhoto(file: File | null) {
    setPhotoBusy(true);
    try {
      await saveAvatar(file);
      onPhoto(file ? Math.floor(Date.now() / 1000) : 0);
      onNotice(file ? 'Foto de perfil atualizada.' : 'Foto de perfil removida.');
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao salvar a foto.');
    } finally {
      setPhotoBusy(false);
      if (picker.current) picker.current.value = '';
    }
  }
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
  const abilities = accountAbilities(user);
  const teams = user.team_codes || [];
  const roleName = user.is_primary ? 'Administrador principal' : profileNames[user.profile || user.role];
  return (
    <div className="profile-page">
      <div className="profile-side">
        <section className="panel" aria-label="Minhas informações">
          <div className="profile-top">
            <span className="profile-photo">
              {user.avatar_version ? (
                <img src={`/api/avatars/${user.id}?v=${user.avatar_version}`} alt="Minha foto de perfil" />
              ) : (
                <span aria-hidden="true">{user.display_name.slice(0, 1).toUpperCase() || '?'}</span>
              )}
            </span>
            <div>
              <b>{user.display_name}</b>
              <span>{roleName}</span>
              <div className="profile-photo-actions">
                <button type="button" disabled={photoBusy} onClick={() => picker.current?.click()}>
                  <Camera size={15} /> {photoBusy ? 'Salvando...' : user.avatar_version ? 'Trocar foto' : 'Colocar foto'}
                </button>
                {!!user.avatar_version && (
                  <button
                    type="button"
                    disabled={photoBusy}
                    onClick={() => window.confirm('Remover sua foto de perfil?') && void changePhoto(null)}
                  >
                    Remover
                  </button>
                )}
              </div>
              <input
                ref={picker}
                type="file"
                accept="image/*"
                aria-label="Escolher foto de perfil"
                hidden
                onChange={(event) => event.target.files?.[0] && void changePhoto(event.target.files[0])}
              />
            </div>
          </div>
          <dl className="profile-data">
            <div>
              <dt>Login</dt>
              <dd>{user.username}</dd>
            </div>
            <div>
              <dt>Cargo</dt>
              <dd>{roleName}</dd>
            </div>
            <div>
              <dt>Equipes</dt>
              <dd>
                {!user.profile ? (
                  'Todas'
                ) : teams.length ? (
                  <span className="profile-teams">
                    {teams.map((code) => (
                      <span key={code} title={code}>
                        {code.replace('RS-OSO-', '')}
                      </span>
                    ))}
                  </span>
                ) : (
                  'Nenhuma equipe vinculada'
                )}
              </dd>
            </div>
            {details && (
              <>
                <div>
                  <dt>Conta criada em</dt>
                  <dd>{new Date(details.created_at).toLocaleDateString('pt-BR')}</dd>
                </div>
                <div>
                  <dt>Conectado em</dt>
                  <dd>{details.sessions === 1 ? 'Só neste navegador' : `${details.sessions} navegadores nos últimos 30 minutos`}</dd>
                </div>
              </>
            )}
          </dl>
        </section>
        <section className="panel profile-look" aria-label="Aparência">
          <div>
            <h2>Aparência</h2>
            <span>Tema, cores, letra e tamanho do texto, só para a sua conta.</span>
          </div>
          <button type="button" onClick={onAppearance}>
            <Palette size={16} aria-hidden="true" /> Personalizar
          </button>
        </section>
        <section className="panel" aria-label="Segurança">
          <form className="password-form" onSubmit={changePassword}>
            <h2>Alterar minha senha</h2>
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
      </div>
      <section className="panel" aria-label="Módulos do meu perfil">
        <h2>Módulos do meu perfil</h2>
        <p className="profile-lead">
          {user.role === 'admin'
            ? 'Os acessos de cada conta são definidos em Usuários.'
            : 'Só para consulta. Para mudar um acesso, fale com um administrador.'}
        </p>
        <ul className="profile-abilities">
          {abilities.map((item) => (
            <li key={item.label} data-on={item.on}>
              {item.on ? <CheckCircle2 size={18} aria-hidden="true" /> : <MinusCircle size={18} aria-hidden="true" />}
              {item.label}
              <small>{item.on ? 'Ativo' : 'Não incluído'}</small>
            </li>
          ))}
        </ul>
        <h3>Telas do meu menu</h3>
        <div className="profile-screens">
          {screens.map((group) => (
            <div key={group.label}>
              <h4>{group.label}</h4>
              <ul>
                {group.names.map((name) => (
                  <li key={name}>{sectionLabel(name)}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
