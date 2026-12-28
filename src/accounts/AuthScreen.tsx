import { type AuthMode, type AuthUser } from './permissions';
import { useState, useEffect } from 'react';
import { RefreshCw, CheckCircle2, UserRound, LockKeyhole, AlertCircle, ArrowRight } from 'lucide-react';
import { PasswordField } from './AccountFields';

export function AuthScreen({
  mode,
  setMode,
  onAuthenticated,
}: {
  mode: AuthMode;
  setMode: (v: AuthMode) => void;
  onAuthenticated: (u: AuthUser) => void;
}) {
  const [name, setName] = useState(''),
    [username, setUsername] = useState(''),
    [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState(''),
    [loading, setLoading] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (mode === 'setup') {
      setName('Administrador');
      setUsername('PlanejamentoSetup');
    }
  }, [mode]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint =
        mode === 'setup' ? '/api/auth/setup' : mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body =
        mode === 'login'
          ? { username, password }
          : { display_name: name, username, password, confirm_password: confirm };
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error || 'Não foi possível concluir a solicitação.');
      if (mode === 'register') {
        setMode('pending');
        setPassword('');
        setConfirm('');
        return;
      }
      onAuthenticated(d.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha de comunicação com o servidor.');
    } finally {
      setLoading(false);
    }
  }
  if (mode === 'loading')
    return (
      <div className="auth-card" role="status">
        <div className="auth-state-icon">
          <RefreshCw size={24} />
        </div>
        <h1>Verificando acesso</h1>
        <p>Aguarde a conexão com o servidor.</p>
      </div>
    );
  if (mode === 'pending')
    return (
      <div className="auth-card">
        <div className="auth-state-icon">
          <CheckCircle2 size={26} />
        </div>
        <h1>Solicitação enviada</h1>
        <p>
          Seu cadastro está aguardando aprovação de um administrador. Depois da aprovação, entre com seu login
          e senha.
        </p>
        <button className="primary auth-button" onClick={() => setMode('login')}>
          Voltar para o login
        </button>
      </div>
    );
  const setup = mode === 'setup',
    register = mode === 'register',
    login = mode === 'login';
  function changeMode(next: AuthMode) {
    setError('');
    setPassword('');
    setConfirm('');
    if (next === 'register') {
      setName('');
      setUsername('');
    }
    setMode(next);
  }
  return (
    <form className="auth-card" onSubmit={submit}>
      <div className="auth-form-heading">
        <h1>{setup ? 'Configuração inicial' : register ? 'Solicitar acesso' : 'Acesse sua conta'}</h1>
        <p>
          {setup
            ? 'Crie a conta do primeiro administrador neste computador servidor.'
            : register
              ? 'Preencha seus dados para solicitar a aprovação de acesso.'
              : 'Planejamento de manutenção'}
        </p>
      </div>
      {setup && (
        <div className="auth-local-warning">
          Esta etapa só funciona no computador servidor, acessando <b>http://localhost:8766</b>.
        </div>
      )}
      <div className="auth-fields">
        {(setup || register) && (
          <label>
            Nome completo
            <input
              required
              maxLength={100}
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="Seu nome"
              autoComplete="name"
            />
          </label>
        )}
        <label>
          Login
          <span className="login-username">
            <UserRound size={18} aria-hidden="true" />
            <input
              required
              minLength={3}
              maxLength={32}
              autoComplete="username"
              value={username}
              onChange={e => setUsername(e.target.value)}
              placeholder="Seu usuário"
            />
          </span>
        </label>
        <PasswordField
          icon={<LockKeyhole size={17} aria-hidden="true" />}
          label="Senha"
          value={password}
          onChange={setPassword}
          autoComplete={login ? 'current-password' : 'new-password'}
          placeholder={login ? 'Sua senha' : 'Mínimo de 12 caracteres'}
        />
        {(setup || register) && (
          <PasswordField
            icon={<LockKeyhole size={17} aria-hidden="true" />}
            label="Confirmar senha"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            placeholder="Repita a senha"
          />
        )}
      </div>
      {error && (
        <div className="auth-error" role="alert">
          <AlertCircle size={17} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      <button className="primary auth-button" disabled={loading}>
        {loading
          ? 'Aguarde…'
          : setup
            ? 'Criar primeiro administrador'
            : register
              ? 'Enviar solicitação'
              : 'Entrar no sistema'}
        {login && !loading && <ArrowRight size={18} aria-hidden="true" />}
      </button>
      {!setup && (
        <div className="auth-links">
          {login ? (
            <>
              <span>Primeiro acesso?</span>
              <button type="button" disabled={loading} onClick={() => changeMode('register')}>
                Solicitar cadastro
              </button>
            </>
          ) : (
            <button type="button" disabled={loading} onClick={() => changeMode('login')}>
              Voltar para o login
            </button>
          )}
        </div>
      )}
      {setup && <small className="auth-note">Use uma senha exclusiva e guarde-a em local seguro.</small>}
    </form>
  );
}
