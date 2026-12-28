import { type Team } from '../planning/models';
import { useState, useEffect } from 'react';
import { writeModuleLabels, profileNames } from './permissions';
import { RefreshCw, X } from 'lucide-react';
import { ProfileOptions, PasswordField } from './AccountFields';

export function UserAdminPanel({ onNotice, teams }: { onNotice: (s: string) => void; teams: Team[] }) {
  const [roleDrafts, setRoleDrafts] = useState<Record<number, string>>({});
  const [roleSaving, setRoleSaving] = useState<number | null>(null);
  const [roleMessage, setRoleMessage] = useState<{ id: number; text: string; error: boolean } | null>(null);
  const [profileTarget, setProfileTarget] = useState<number | null>(null);
  const [assignedTeams, setAssignedTeams] = useState<string[]>([]);
  const [seeValues, setSeeValues] = useState(false);
  const [allowExport, setAllowExport] = useState(false);
  const [writeModules, setWriteModules] = useState<string[]>(Object.keys(writeModuleLabels));
  const [users, setUsers] = useState<any[]>([]),
    [loading, setLoading] = useState(false),
    [roles, setRoles] = useState<Record<number, string>>({});
  const [newName, setNewName] = useState(''),
    [newUsername, setNewUsername] = useState(''),
    [newPassword, setNewPassword] = useState(''),
    [newRole, setNewRole] = useState('user');
  const [createBusy, setCreateBusy] = useState(false),
    [createError, setCreateError] = useState(''),
    [createSuccess, setCreateSuccess] = useState('');
  const [resetTarget, setResetTarget] = useState<any | null>(null),
    [resetValue, setResetValue] = useState(''),
    [resetConfirm, setResetConfirm] = useState(''),
    [resetError, setResetError] = useState(''),
    [resetBusy, setResetBusy] = useState(false);
  async function load() {
    setLoading(true);
    try {
      const r = await fetch('/api/admin/users');
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao consultar usuários.');
      setUsers(d.users || []);
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao consultar usuários.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function act(id: number, action: string, body: any = {}, message = 'Operação concluída.') {
    try {
      const r = await fetch(`/api/admin/users/${id}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha na operação.');
      onNotice(message);
      await load();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha na operação.');
    }
  }
  async function approve(id: number) {
    await act(
      id,
      'approve',
      { role: roles[id] || 'user' },
      'Cadastro aprovado. O usuário já pode entrar no sistema.'
    );
  }
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreateError('');
    setCreateSuccess('');
    const displayName = newName.trim(),
      username = newUsername.trim();
    if (!displayName) {
      setCreateError('Informe o nome completo.');
      return;
    }
    if (!/^[A-Za-z0-9_.-]{3,32}$/.test(username)) {
      setCreateError(
        'O login deve ter de 3 a 32 caracteres e usar apenas letras sem acento, números, ponto, hífen ou sublinhado.'
      );
      return;
    }
    if (newPassword.length < 12) {
      setCreateError('A senha inicial precisa ter pelo menos 12 caracteres.');
      return;
    }
    setCreateBusy(true);
    try {
      const r = await fetch('/api/admin/users', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ display_name: displayName, username, password: newPassword, role: newRole }),
      });
      const d = await r
        .json()
        .catch(() => ({
          error: `O servidor respondeu com HTTP ${r.status}, mas não retornou uma mensagem válida.`,
        }));
      if (!r.ok) throw Error(d.error || `Não foi possível criar a conta (HTTP ${r.status}).`);
      setNewName('');
      setNewUsername('');
      setNewPassword('');
      setNewRole('user');
      setCreateSuccess(`A conta de ${displayName} foi criada e já pode acessar o sistema.`);
      onNotice('Conta criada e liberada para acesso.');
      await load();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Falha ao criar usuário.';
      setCreateError(message);
      onNotice(message);
    } finally {
      setCreateBusy(false);
    }
  }
  async function changeRole(
    id: number,
    body: {
      role: string;
      team_codes?: string[];
      can_view_values?: boolean;
      can_export?: boolean;
      write_modules?: string[];
    }
  ) {
    setRoleSaving(id);
    setRoleMessage(null);
    try {
      const response = await fetch(`/api/admin/users/${id}/role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok || !result.user)
        throw Error(
          result.error || 'O servidor não confirmou o novo perfil. Atualize a página e tente novamente.'
        );
      setUsers(previous => previous.map(user => (user.id === id ? { ...user, ...result.user } : user)));
      setRoleDrafts(previous => {
        const updated = { ...previous };
        delete updated[id];
        return updated;
      });
      setRoleMessage({ id, text: 'Perfil salvo.', error: false });
      return true;
    } catch (error) {
      setRoleMessage({
        id,
        text: error instanceof Error ? error.message : 'Falha ao salvar o perfil.',
        error: true,
      });
      return false;
    } finally {
      setRoleSaving(null);
    }
  }
  async function toggleActive(u: any) {
    await act(
      u.id,
      'status',
      { active: u.status !== 'active' },
      u.status === 'active' ? 'Conta desativada e sessões encerradas.' : 'Conta reativada.'
    );
  }
  async function deleteAccount(u: any) {
    if (
      !window.confirm(
        `Excluir DEFINITIVAMENTE a conta de ${u.display_name} (login: ${u.username})?\n\nO login ficará livre para ser cadastrado novamente. Esta ação não pode ser desfeita. Os históricos de operações já realizados serão preservados.`
      )
    )
      return;
    const typed = window.prompt(`Para confirmar a exclusão, digite exatamente o login: ${u.username}`);
    if (typed !== u.username) {
      onNotice('Exclusão cancelada: o login digitado não confere.');
      return;
    }
    try {
      const r = await fetch(`/api/admin/users/${u.id}`, { method: 'DELETE', credentials: 'same-origin' });
      const d = await r.json().catch(() => ({ error: `O servidor respondeu com HTTP ${r.status}.` }));
      if (!r.ok) throw Error(d.error || 'Falha ao excluir a conta.');
      onNotice(`Conta ${u.username} excluída. O login está liberado para reutilização.`);
      await load();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao excluir a conta.');
    }
  }
  async function restartLessons(u: any) {
    if (
      !window.confirm(
        `Recomeçar as aulas de ${u.display_name}? Na próxima entrada, a pessoa volta para a Aula 1.`
      )
    )
      return;
    try {
      const r = await fetch('/api/admin/tutorial/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: u.id }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Falha ao recomeçar as aulas.');
      onNotice(`Aulas de ${u.display_name} recomeçadas.`);
      await load();
    } catch (e) {
      onNotice(e instanceof Error ? e.message : 'Falha ao recomeçar as aulas.');
    }
  }
  function resetPassword(u: any) {
    setResetTarget(u);
    setResetValue('');
    setResetConfirm('');
    setResetError('');
  }
  async function submitResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setResetError('');
    if (resetValue.length < 12) {
      setResetError('A nova senha precisa ter pelo menos 12 caracteres.');
      return;
    }
    if (resetValue !== resetConfirm) {
      setResetError('As senhas não conferem.');
      return;
    }
    if (!resetTarget) return;
    setResetBusy(true);
    try {
      const r = await fetch(`/api/admin/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ new_password: resetValue }),
      });
      const d = await r.json().catch(() => ({ error: `O servidor respondeu com HTTP ${r.status}.` }));
      if (!r.ok) throw Error(d.error || 'Falha ao redefinir a senha.');
      onNotice('Senha redefinida e sessões anteriores encerradas.');
      setResetTarget(null);
      setResetValue('');
      setResetConfirm('');
    } catch (e) {
      setResetError(e instanceof Error ? e.message : 'Falha ao redefinir a senha.');
    } finally {
      setResetBusy(false);
    }
  }
  const pending = users.filter(u => u.status === 'pending'),
    active = users.filter(u => u.status === 'active'),
    inactive = users.filter(u => u.status === 'inactive' || u.status === 'rejected');
  return (
    <section className="panel user-admin-panel">
      <div className="panelhead">
        <div>
          <p>Aprove solicitações, defina permissões e controle as contas individuais.</p>
        </div>
        <button onClick={load} disabled={loading}>
          <RefreshCw size={15} /> Atualizar
        </button>
      </div>
      <div className="user-limits">
        <div>
          <b>Administradores</b>
          <strong>{active.filter(u => u.role === 'admin').length} / 2</strong>
        </div>
        <div>
          <b>Usuários comuns</b>
          <strong>{active.filter(u => u.role !== 'admin').length} / 5</strong>
        </div>
        <div>
          <b>Solicitações pendentes</b>
          <strong>{pending.length}</strong>
        </div>
      </div>
      <h3>Solicitações aguardando aprovação</h3>
      {pending.length === 0 ? (
        <p className="muted">Nenhuma solicitação pendente.</p>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th>Nome</th>
                <th>Login</th>
                <th>Solicitado em</th>
                <th>Perfil a conceder</th>
                <th>Ações</th>
              </tr>
            </thead>
            <tbody>
              {pending.map(u => (
                <tr key={u.id}>
                  <td>{u.display_name}</td>
                  <td>{u.username}</td>
                  <td>{u.created_at ? new Date(u.created_at).toLocaleString('pt-BR') : '—'}</td>
                  <td>
                    <select
                      value={roles[u.id] || 'user'}
                      onChange={e => setRoles(v => ({ ...v, [u.id]: e.target.value }))}
                    >
                      <ProfileOptions />
                    </select>
                  </td>
                  <td>
                    <div className="user-actions">
                      <button className="primary" onClick={() => approve(u.id)}>
                        Aprovar
                      </button>
                      <button
                        className="danger"
                        onClick={() => {
                          if (window.confirm(`Recusar cadastro de ${u.display_name}?`))
                            act(u.id, 'reject', {}, 'Solicitação recusada.');
                        }}
                      >
                        Recusar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h3>Contas ativas</h3>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th>Nome</th>
              <th>Login</th>
              <th>Perfil</th>
              <th>Situação</th>
              <th>Aulas</th>
              <th>Ações</th>
            </tr>
          </thead>
          <tbody>
            {active.map(u => (
              <tr key={u.id}>
                <td>
                  {u.display_name}
                  {u.is_primary && <span className="primary-account-tag">Conta principal</span>}
                </td>
                <td>{u.username}</td>
                <td>
                  {u.is_primary ? (
                    <b className="primary-role-label">Administrador principal</b>
                  ) : (
                    <div>
                      <div className="user-actions">
                        <select
                          aria-label={`Perfil de ${u.display_name}`}
                          disabled={roleSaving !== null || loading}
                          value={roleDrafts[u.id] ?? (u.profile || u.role)}
                          onChange={event => {
                            setRoleMessage(null);
                            setRoleDrafts(previous => ({ ...previous, [u.id]: event.target.value }));
                          }}
                        >
                          <ProfileOptions />
                        </select>
                        {roleDrafts[u.id] && roleDrafts[u.id] !== (u.profile || u.role) && (
                          <button
                            type="button"
                            className="primary"
                            disabled={roleSaving !== null || loading}
                            onClick={() => void changeRole(u.id, { role: roleDrafts[u.id] })}
                          >
                            {roleSaving === u.id ? 'Salvando…' : 'Salvar perfil'}
                          </button>
                        )}
                      </div>
                      {roleMessage && roleMessage.id === u.id && (
                        <small
                          className={roleMessage.error ? 'create-feedback error' : 'create-feedback success'}
                          role={roleMessage.error ? 'alert' : 'status'}
                        >
                          {roleMessage.text}
                        </small>
                      )}
                    </div>
                  )}
                </td>
                <td>
                  <span className="account-state active">Ativa</span>
                </td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {u.tutorial_done || 0} de 5{' '}
                  <button
                    type="button"
                    className="day-link"
                    title={`Recomeçar as aulas de ${u.display_name}`}
                    onClick={() => void restartLessons(u)}
                  >
                    Recomeçar
                  </button>
                </td>
                <td>
                  <div className="user-actions">
                    {u.profile && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileTarget(u.id);
                          setAssignedTeams(JSON.parse(u.profile_teams || '[]'));
                          setSeeValues(!!u.can_view_values);
                          setAllowExport(!!u.can_export);
                          setWriteModules(
                            JSON.parse(u.write_modules || JSON.stringify(Object.keys(writeModuleLabels)))
                          );
                        }}
                      >
                        Permissões
                      </button>
                    )}
                    <button onClick={() => resetPassword(u)}>Redefinir senha</button>
                    {u.is_primary ? (
                      <span className="protected-account">Protegida</span>
                    ) : (
                      <button
                        className="danger"
                        onClick={() => {
                          if (
                            window.confirm(
                              `Desativar a conta de ${u.display_name}? As sessões abertas serão encerradas.`
                            )
                          )
                            toggleActive(u);
                        }}
                      >
                        Desativar
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {inactive.length > 0 && (
        <>
          <h3>Contas desativadas ou recusadas</h3>
          <p className="muted">
            As vagas contam apenas contas ativas. Exclua definitivamente contas antigas para liberar o login
            para reutilização; os históricos operacionais já registrados são preservados.
          </p>
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th>Nome</th>
                  <th>Login</th>
                  <th>Perfil</th>
                  <th>Situação</th>
                  <th>Ações</th>
                </tr>
              </thead>
              <tbody>
                {inactive.map(u => (
                  <tr key={u.id}>
                    <td>{u.display_name}</td>
                    <td>{u.username}</td>
                    <td>{profileNames[(u.profile || u.role) as keyof typeof profileNames] || '—'}</td>
                    <td>
                      <span className="account-state">
                        {u.status === 'inactive' ? 'Desativada' : 'Recusada'}
                      </span>
                    </td>
                    <td>
                      <div className="user-actions">
                        {u.status === 'inactive' && <button onClick={() => toggleActive(u)}>Reativar</button>}
                        <button className="danger" onClick={() => deleteAccount(u)}>
                          Excluir definitivamente
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <h3>Criar conta diretamente</h3>
      <form className="user-create-form" onSubmit={create} noValidate>
        <label>
          Nome completo
          <input
            maxLength={100}
            autoComplete="off"
            value={newName}
            onChange={e => {
              setNewName(e.target.value);
              setCreateError('');
              setCreateSuccess('');
            }}
            placeholder="Nome e sobrenome"
          />
        </label>
        <label>
          Login
          <input
            minLength={3}
            maxLength={32}
            autoComplete="off"
            value={newUsername}
            onChange={e => {
              setNewUsername(e.target.value);
              setCreateError('');
              setCreateSuccess('');
            }}
            placeholder="Ex.: maria.silva"
          />
        </label>
        <PasswordField
          label="Senha inicial"
          value={newPassword}
          onChange={v => {
            setNewPassword(v);
            setCreateError('');
            setCreateSuccess('');
          }}
          placeholder="Mínimo de 12 caracteres"
        />
        <label>
          Perfil
          <select value={newRole} onChange={e => setNewRole(e.target.value)}>
            <ProfileOptions />
          </select>
        </label>
        {createError && (
          <div className="create-feedback error" role="alert">
            {createError}
          </div>
        )}
        {createSuccess && (
          <div className="create-feedback success" role="status">
            {createSuccess}
          </div>
        )}
        <button className="primary" type="submit" disabled={createBusy || loading}>
          {createBusy ? 'Criando conta...' : 'Criar e liberar acesso'}
        </button>
        <small className="create-help">
          Login: 3 a 32 caracteres, sem espaços ou acentos. Senha: mínimo de 12 caracteres.
        </small>
      </form>
      <small className="auth-note">
        Limites controlados no servidor: até 2 administradores ativos e 5 usuários comuns ativos. A aprovação
        e a desativação também revogam o acesso conforme as permissões.
      </small>
      {profileTarget !== null &&
        (() => {
          const user = active.find(item => item.id === profileTarget);
          return (
            user?.profile && (
              <div className="overlay">
                <form
                  className="modal reset-password-modal"
                  onSubmit={async event => {
                    event.preventDefault();
                    if (
                      await changeRole(user.id, {
                        role: user.profile,
                        team_codes: assignedTeams,
                        can_view_values: seeValues,
                        can_export: allowExport,
                        write_modules: writeModules,
                      })
                    )
                      setProfileTarget(null);
                  }}
                >
                  <div className="modalhead">
                    <h2>Permissões de {user.display_name}</h2>
                  </div>
                  {['planner', 'supervisor'].includes(user.profile) && (
                    <fieldset>
                      <legend>Equipes autorizadas a editar</legend>
                      <div className="user-actions">
                        <button type="button" onClick={() => setAssignedTeams(teams.map(team => team.code))}>
                          Selecionar todas
                        </button>
                        <button type="button" onClick={() => setAssignedTeams([])}>
                          Limpar seleção
                        </button>
                      </div>
                      {!assignedTeams.length && (
                        <p className="muted">
                          Nenhuma equipe vinculada. A conta não poderá editar programações.
                        </p>
                      )}
                      <div className="bulk-support-options">
                        {teams.map(team => (
                          <label key={team.code}>
                            <input
                              type="checkbox"
                              checked={assignedTeams.includes(team.code)}
                              onChange={event =>
                                setAssignedTeams(previous =>
                                  event.target.checked
                                    ? [...previous, team.code]
                                    : previous.filter(code => code !== team.code)
                                )
                              }
                            />
                            {team.code}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {['planner', 'supervisor'].includes(user.profile) && (
                    <fieldset>
                      <legend>Módulos com edição permitida</legend>
                      <div className="bulk-support-options">
                        {Object.entries(writeModuleLabels)
                          .filter(([key]) => user.profile === 'supervisor' || key !== 'returns')
                          .map(([key, label]) => (
                            <label key={key}>
                              <input
                                type="checkbox"
                                checked={writeModules.includes(key)}
                                onChange={event =>
                                  setWriteModules(previous =>
                                    event.target.checked
                                      ? [...previous, key]
                                      : previous.filter(item => item !== key)
                                  )
                                }
                              />
                              {label}
                            </label>
                          ))}
                      </div>
                    </fieldset>
                  )}
                  <div className="bulk-support-options">
                    <label>
                      <input
                        type="checkbox"
                        checked={seeValues}
                        onChange={event => setSeeValues(event.target.checked)}
                      />{' '}
                      Ver valores
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={allowExport}
                        onChange={event => setAllowExport(event.target.checked)}
                      />{' '}
                      Exportar relatórios
                    </label>
                  </div>
                  <div className="confirmrow">
                    <button
                      type="button"
                      disabled={roleSaving !== null}
                      onClick={() => setProfileTarget(null)}
                    >
                      Cancelar
                    </button>
                    <button className="primary" type="submit" disabled={roleSaving !== null}>
                      Salvar permissões
                    </button>
                  </div>
                  {roleMessage && roleMessage.id === user.id && roleMessage.error && (
                    <small className="create-feedback error" role="alert">
                      {roleMessage.text}
                    </small>
                  )}
                </form>
              </div>
            )
          );
        })()}
      {resetTarget && (
        <div
          className="overlay"
          onClick={() => {
            if (!resetBusy) setResetTarget(null);
          }}
        >
          <form
            className="modal reset-password-modal"
            onSubmit={submitResetPassword}
            onClick={e => e.stopPropagation()}
          >
            <div className="modalhead">
              <div>
                <h2>Redefinir senha</h2>
                <small>
                  Conta: {resetTarget.display_name} · Login: {resetTarget.username}
                </small>
              </div>
              <button type="button" onClick={() => setResetTarget(null)} disabled={resetBusy}>
                <X />
              </button>
            </div>
            <PasswordField
              label="Nova senha"
              value={resetValue}
              onChange={setResetValue}
              placeholder="Mínimo de 12 caracteres"
            />
            <PasswordField
              label="Confirmar nova senha"
              value={resetConfirm}
              onChange={setResetConfirm}
              placeholder="Repita a nova senha"
            />
            <small className="create-help">
              A senha deve conter pelo menos 12 caracteres. As sessões anteriores serão encerradas após a
              redefinição.
            </small>
            {resetError && (
              <div className="create-feedback error" role="alert">
                {resetError}
              </div>
            )}
            <div className="confirmrow">
              <button type="button" onClick={() => setResetTarget(null)} disabled={resetBusy}>
                Cancelar
              </button>
              <button className="primary" type="submit" disabled={resetBusy}>
                {resetBusy ? 'Salvando...' : 'Redefinir senha'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
