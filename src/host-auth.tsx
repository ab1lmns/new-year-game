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

  function changeMode(signingUp: boolean) {
    setRegistration(signingUp);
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
    <span className="account-symbol" aria-hidden="true">✧</span>
    <h1>Проверьте почту</h1>
    <p className="subtitle" role="status">Откройте письмо на <strong>{email}</strong> и подтвердите адрес, чтобы войти.</p>
    <button className="button secondary" onClick={() => changeMode(false)}>Вернуться ко входу</button>
  </section>;

  return <section className="panel account-card">
    <span className="account-symbol" aria-hidden="true">✧</span>
    <p className="tag">Пульт ведущего</p>
    <h1>{registration ? 'Создать аккаунт' : 'Вход администратора'}</h1>
    <p className="subtitle">{registration
      ? 'Укажите email, к которому у вас есть доступ. Права ведущего выдаются после регистрации.'
      : 'Войдите, чтобы создать комнату и управлять игрой.'}</p>
    <form key={String(registration)} onSubmit={event => void submit(event)}>
      <label htmlFor="admin-email">Email</label>
      <input id="admin-email" name="email" type="email" autoComplete="username" placeholder="name@example.com" value={email}
        onChange={event => setEmail(event.target.value)} required />
      <label htmlFor="admin-password">Пароль</label>
      <input id="admin-password" name="password" type="password" autoComplete={registration ? 'new-password' : 'current-password'}
        minLength={registration ? 8 : undefined} placeholder={registration ? 'Минимум 8 символов' : undefined} required />
      <button className="button primary" disabled={busy}>{registration ? 'Зарегистрироваться' : 'Войти'}</button>
    </form>
    {failure && <p className="notice" role="alert">{failure}</p>}
    <div className="account-switch">
      <span>{registration ? 'Уже есть аккаунт?' : 'Впервые здесь?'}</span>
      <button className="text-button" type="button" disabled={busy} onClick={() => changeMode(!registration)}>
        {registration ? 'Войти' : 'Создать аккаунт'}
      </button>
    </div>
  </section>;
}
