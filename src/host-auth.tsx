import { useState, type FormEvent } from 'react';
import { adminClient } from './supabase';

const messages: Record<string, string> = {
  invalid_credentials: 'Проверьте email и пароль.',
  email_not_confirmed: 'Подтвердите email по ссылке из письма.',
  email_address_not_authorized: 'Отправка писем на этот адрес ещё не настроена.',
  user_already_exists: 'Для этого адреса уже есть аккаунт. Попробуйте войти.',
  weak_password: 'Выберите более надёжный пароль.',
  signup_disabled: 'Регистрация пока отключена.',
  over_email_send_rate_limit: 'Лимит отправки писем исчерпан. Попробуйте позже.',
};

export function HostAuth({ linkError }: { linkError: boolean }) {
  const [registration, setRegistration] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(linkError ? 'Ссылка недействительна или устарела. Попробуйте войти.' : '');
  const [awaitingEmail, setAwaitingEmail] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  function changeMode(signingUp: boolean) {
    setRegistration(signingUp);
    setShowPassword(false);
    setAwaitingEmail(false);
    setFailure('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: email.trim(), password: String(form.get('password')) };
    setBusy(true);
    setFailure('');
    try {
      const { data, error } = registration
        ? await adminClient!.auth.signUp({
          ...credentials,
          options: { emailRedirectTo: new URL('/host', location.origin).href },
        })
        : await adminClient!.auth.signInWithPassword(credentials);

      if (error) {
        setFailure(messages[error.code ?? ''] ?? (error.status === 429
          ? 'Слишком много попыток. Попробуйте позже.'
          : 'Не удалось ' + (registration ? 'создать аккаунт' : 'войти') + '. Попробуйте ещё раз.'));
      } else if (registration && !data.session) {
        setAwaitingEmail(true);
      }
    } catch {
      setFailure('Связь потеряна. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }

  if (awaitingEmail) return <section className="panel account-card">
    <div className="menu-ornament" aria-hidden="true"><span>✉</span></div>
    <h1>Проверьте почту</h1>
    <p className="subtitle" role="status">Откройте письмо на <strong>{email}</strong> и подтвердите адрес, чтобы войти.</p>
    <button className="button secondary" onClick={() => changeMode(false)}>Вернуться ко входу</button>
  </section>;

  return <section className="panel account-card">
    <div className="food-row" aria-hidden="true"><span>🍖</span><span>🍊</span><span>🥟</span><span>🍇</span><span>🍗</span></div>
    <div className="menu-ornament" aria-hidden="true"><span>🔥</span></div>
    <h1>{registration ? 'Создать аккаунт' : 'Вход ведущего'}</h1>
    <p className="subtitle">{registration
      ? 'Подтвердите почту, чтобы создавать комнаты.'
      : 'Войдите, чтобы создать комнату и пригласить гостей.'}</p>
    <div className="account-tabs" role="group" aria-label="Вход или регистрация">
      <button type="button" aria-pressed={!registration} disabled={busy} onClick={() => changeMode(false)}>Вход</button>
      <button type="button" aria-pressed={registration} disabled={busy} onClick={() => changeMode(true)}>Регистрация</button>
    </div>
    <form key={String(registration)} onSubmit={event => void submit(event)}>
      <label htmlFor="admin-email">Email</label>
      <input id="admin-email" name="email" type="email" autoComplete="username" placeholder="name@example.com" value={email}
        onChange={event => setEmail(event.target.value)} required />
      <label htmlFor="admin-password">Пароль</label>
      <div className="password-field">
        <input id="admin-password" name="password" type={showPassword ? 'text' : 'password'}
          autoComplete={registration ? 'new-password' : 'current-password'} minLength={registration ? 8 : undefined}
          placeholder={registration ? 'Минимум 8 символов' : undefined} required />
        <button className="text-button" type="button" onClick={() => setShowPassword(value => !value)}>
          {showPassword ? 'Скрыть' : 'Показать'}
        </button>
      </div>
      <button className="button primary" disabled={busy}>{registration ? 'Зарегистрироваться' : 'Войти'}</button>
    </form>
    {failure && <p className="notice" role="alert">{failure}</p>}
  </section>;
}
