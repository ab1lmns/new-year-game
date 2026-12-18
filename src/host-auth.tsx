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
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(linkError ? 'Ссылка недействительна или устарела. Попробуйте войти.' : '');
  const [showPassword, setShowPassword] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = { email: email.trim(), password: String(form.get('password')) };
    setBusy(true);
    setFailure('');
    try {
      let { data, error } = await adminClient!.auth.signInWithPassword(credentials);
      if (error?.code === 'invalid_credentials') {
        const signUp = await adminClient!.auth.signUp(credentials);
        if (!signUp.error) {
          data = { user: signUp.data.user, session: signUp.data.session } as typeof data;
          error = null;
        } else if (signUp.error.code === 'user_already_exists') {
          error = { ...signUp.error, code: 'invalid_credentials' } as typeof error;
        } else {
          error = signUp.error;
        }
      }

      if (error) {
        setFailure(messages[error.code ?? ''] ?? (error.status === 429
          ? 'Слишком много попыток. Попробуйте позже.'
          : 'Не удалось войти. Попробуйте ещё раз.'));
      } else if (!data.session) {
        setFailure('Отключите «Confirm email» в настройках Supabase (Authentication → Providers → Email).');
      }
    } catch {
      setFailure('Связь потеряна. Попробуйте ещё раз.');
    } finally {
      setBusy(false);
    }
  }

  return <section className="panel account-card">
    <div className="food-row" aria-hidden="true"><span>🍖</span><span>🍊</span><span>🥟</span><span>🍇</span><span>🍗</span></div>
    <div className="menu-ornament" aria-hidden="true"><span>🔥</span></div>
    <h1>Вход ведущего</h1>
    <p className="subtitle">Введите любой email и пароль — если аккаунта нет, он создастся автоматически.</p>
    <form onSubmit={event => void submit(event)}>
      <label htmlFor="admin-email">Email</label>
      <input id="admin-email" name="email" type="email" autoComplete="username" placeholder="name@example.com" value={email}
        onChange={event => setEmail(event.target.value)} required />
      <label htmlFor="admin-password">Пароль</label>
      <div className="password-field">
        <input id="admin-password" name="password" type={showPassword ? 'text' : 'password'}
          autoComplete="current-password" minLength={8} placeholder="Минимум 8 символов" required />
        <button className="text-button" type="button" onClick={() => setShowPassword(value => !value)}>
          {showPassword ? 'Скрыть' : 'Показать'}
        </button>
      </div>
      <button className="button primary" disabled={busy}>Войти</button>
    </form>
    {failure && <p className="notice" role="alert">{failure}</p>}
  </section>;
}
