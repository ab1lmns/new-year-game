import { type FormEvent, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import { ApiError, api, errorText, getSession, storeSession, usePhase, useRoom } from './client';
import { adminClient, isCloud } from './supabase';
import { useGuestProgress } from './guest-progress';
import { DEFAULT_TARGET, MAX_PLAYERS, MAX_TARGET, type GuestSnapshot, type HostSnapshot, type Phase, type ScreenSnapshot, type Session } from './protocol';
import { doneness, Garland, Grill, Progress, Results, Skewer, Winter } from './scene';
import './styles.css';

const hostKey = isCloud ? 'dinner-cloud:host' : 'shashlyk:host';
const labels: Record<Phase, string> = {
  lobby: 'Лобби', countdown: 'Обратный отсчёт', playing: 'Идёт раунд', finished: 'Итоги раунда',
};

function Brand() {
  return <a className="brand" href="/" aria-label="Новогодний Ужин, главная">
    <span aria-hidden="true">✧</span> Новогодний<span className="brand-accent">Ужин</span>
  </a>;
}

function Layout({ children, mode = '' }: { children: React.ReactNode; mode?: string }) {
  return <>
    <Winter />
    <div className={'layout ' + mode}>
      <header className="site-header"><Brand /></header>
      <main>{children}</main>
    </div>
  </>;
}

function useInvitation(code: string) {
  const [origin, setOrigin] = useState(location.origin);
  useEffect(() => {
    if (!['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return;
    const controller = new AbortController();
    void api<{ address: string | null }>('/network', undefined, undefined, controller.signal).then(({ address }) => {
      if (!address || controller.signal.aborted) return;
      const url = new URL(location.origin);
      url.hostname = address;
      setOrigin(url.origin);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  return origin + '/join/' + code;
}

function Invite({ code }: { code: string }) {
  const url = useInvitation(code);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    setQr('');
    void QRCode.toDataURL(url, { margin: 2, width: 400, color: { dark: '#152238', light: '#fff8e9' } })
      .then(result => { if (active) setQr(result); }).catch(() => {});
    return () => { active = false; };
  }, [url]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      const input = document.createElement('textarea');
      input.value = url;
      input.style.cssText = 'position:fixed;left:-9999px';
      document.body.appendChild(input);
      input.select();
      const success = document.execCommand('copy');
      input.remove();
      setCopied(success);
      if (!success) window.prompt('Ссылка для гостей', url);
    }
  }

  return <section className="invite">
    <p className="tag">Вход в игру</p>
    <div className="room-code">{code}</div>
    <div className="qr">{qr && <img src={qr} alt={'QR-код комнаты ' + code} />}</div>
    <button className="button secondary" type="button" onClick={() => void copy()}>
      {copied ? 'Ссылка скопирована' : 'Скопировать ссылку'}
    </button>
    <a className="invite-url" href={url}>{url}</a>
  </section>;
}

function Connection({ error, loading = false }: { error: unknown; loading?: boolean }) {
  if (error instanceof ApiError) return <p className="notice" role="status">{error.message}</p>;
  if (error) return <p className="notice" role="status">Переподключаемся…</p>;
  return loading ? <p className="muted" role="status">Загрузка…</p> : null;
}

function HostSignIn() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setFailure('');
    try {
      const { error } = await adminClient!.auth.signInWithPassword({
        email: String(form.get('email')).trim(),
        password: String(form.get('password')),
      });
      if (error) {
        setFailure(error.code === 'invalid_credentials'
          ? 'Неверный email или пароль'
          : 'Не удалось войти. Проверьте подключение и учётную запись');
      }
    } catch (error) {
      setFailure(errorText(error));
    } finally {
      setBusy(false);
    }
  }

  return <Layout mode="guest"><section className="panel join-panel">
    <p className="tag">Пульт ведущего</p>
    <h1>Вход администратора</h1>
    <form onSubmit={event => void signIn(event)}>
      <label htmlFor="admin-email">Email</label>
      <input id="admin-email" name="email" type="email" autoComplete="username" required />
      <label htmlFor="admin-password">Пароль</label>
      <input id="admin-password" name="password" type="password" autoComplete="current-password" required />
      <button className="button primary" disabled={busy}>Войти</button>
    </form>
    {failure && <p className="notice" role="alert">{failure}</p>}
  </section></Layout>;
}

function CloudHost() {
  const [userId, setUserId] = useState<string | null>();
  useEffect(() => {
    const { data } = adminClient!.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  if (userId === undefined) return <Layout><Connection error={undefined} loading /></Layout>;
  if (!userId) return <HostSignIn />;
  return <Host key={userId} sessionKey={hostKey + ':' + userId} />;
}

function Host({ sessionKey = hostKey }: { sessionKey?: string }) {
  const [session, setSession] = useState(() => getSession(sessionKey));
  const [target, setTarget] = useState(String(DEFAULT_TARGET));
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const { state, error, accept } = useRoom<HostSnapshot>(session && '/' + session.code + '/host', session?.token, 700);
  const { phase, seconds } = usePhase(state);
  const room = state?.snapshot;

  useEffect(() => {
    if (room) setTarget(String(room.target));
  }, [room?.target]);

  async function create() {
    setBusy(true);
    setFailure('');
    try {
      const created = await api<Session>('', undefined, {});
      storeSession(sessionKey, created);
      setSession(created);
      setTarget(String(DEFAULT_TARGET));
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  async function change(action: 'start' | 'end' | 'reset') {
    if (!session || !room) return;
    setBusy(true);
    setFailure('');
    try {
      accept(await api<HostSnapshot>('/' + session.code + '/' + action, session.token, {
        roundId: room.roundId, ...(action === 'start' && { target: Number(target) }),
      }));
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  if (!session || error instanceof ApiError && [403, 404].includes(error.status)) {
    return <Layout mode="landing"><section className="hero">
      <p className="tag">Пульт ведущего</p>
      <h1 className="game-title">Новогодний <em>Ужин</em></h1>
      <p className="subtitle">Создайте комнату и пригласите гостей по QR-коду.</p>
      <button className="button primary" onClick={() => void create()} disabled={busy}>Создать комнату</button>
      {failure && <p className="notice" role="alert">{failure}</p>}
      {isCloud && <button className="button secondary" onClick={() => void adminClient!.auth.signOut({ scope: 'local' })}>Выйти</button>}
      <div className="hero-grill"><Skewer taps={100} /><Grill /></div>
    </section></Layout>;
  }

  return <Layout mode="host"><div className="head-row">
    <div><p className="tag">Пульт ведущего</p><h1>Комната <em>{session.code}</em></h1></div>
    <div className="host-actions">
      <a className="button secondary" href={'/screen/' + session.code} target="_blank" rel="noreferrer">Открыть проектор ↗</a>
      {isCloud && <button className="button secondary" onClick={() => void adminClient!.auth.signOut({ scope: 'local' })}>Выйти</button>}
    </div>
  </div>
  <Connection error={error} loading={!room} />
  {room && phase && <div className="host-grid">
    <div className="panel"><Invite code={room.code} /></div>
    <section className="panel controls">
      <p className="tag">{labels[phase]}</p>
      <h2>{phase === 'countdown' ? 'Старт через ' + seconds : phase === 'playing' ? 'Жарим!' : phase === 'finished' ? 'Раунд завершён' : 'Настройки раунда'}</h2>
      {phase === 'lobby' && <form onSubmit={event => { event.preventDefault(); void change('start'); }}>
        <label htmlFor="target">Тапов до готовности</label>
        <input id="target" type="number" inputMode="numeric" required min={1} max={MAX_TARGET} value={target} onChange={event => setTarget(event.target.value)} />
        <button className="button primary" disabled={busy || Boolean(error) || room.count === 0}>Начать раунд</button>
      </form>}
      {(phase === 'playing' || phase === 'countdown') &&
        <button className="button secondary" disabled={busy || Boolean(error)} onClick={() => void change('end')}>Завершить раунд</button>}
      {phase === 'finished' &&
        <button className="button primary" disabled={busy || Boolean(error)} onClick={() => void change('reset')}>Новый раунд</button>}
      {failure && <p className="notice" role="alert">{failure}</p>}
      <div className="host-count"><strong>{room.count}</strong> / {MAX_PLAYERS} гостей
        {phase !== 'lobby' && <span>{room.finished} приготовили</span>}
      </div>
      {room.count === 0 && <p className="muted">Ожидаем первого гостя.</p>}
      {phase === 'lobby' && <ul className="guest-list">{room.players.map(player => <li key={player.id}>{player.name}</li>)}</ul>}
    </section>
    {phase !== 'lobby' && <section className="panel full-width"><h2>{phase === 'finished' ? 'Результаты' : 'Ход раунда'}</h2>
      <Results players={room.players} target={room.target} live={phase !== 'finished'} />
    </section>}
  </div>}
  </Layout>;
}

function Screen({ code }: { code: string }) {
  const { state, error } = useRoom<ScreenSnapshot>('/' + code + '/screen', undefined, 650);
  const { phase, seconds, cheer } = usePhase(state);
  const room = state?.snapshot;
  return <Layout mode="screen">
    <Connection error={error} loading={!room} />
    {room && phase === 'lobby' && <div className="screen-lobby">
      <section className="hero"><h1 className="game-title">Новогодний <em>Ужин</em></h1>
        <p className="subtitle">Сканируйте QR-код и присоединяйтесь!</p>
        <div className="hero-grill"><Skewer taps={82} /><Grill /></div>
        <div className="pill"><b>{room.count}</b> / {MAX_PLAYERS} игроков</div>
      </section>
      <div className="panel"><Invite code={code} /></div>
    </div>}
    {room && (phase === 'countdown' || phase === 'playing') && <section className="live-screen">
      <p className="tag">Комната {code}</p>
      <h1>{seconds ? 'Готовимся' : 'Жарим!'}</h1>
      <div className="pill"><b>{room.finished}</b> / {room.count} приготовили</div>
      <div className="leaders">
        {room.leaders.map(player => <article className="leader panel" key={player.id}>
          <strong>{player.place ? player.place + '. ' : ''}{player.name}</strong>
          <Skewer taps={player.taps} target={room.target} />
          <Progress taps={player.taps} target={room.target} />
          <small>{player.taps} / {room.target} · {doneness(player.taps, room.target)}</small>
        </article>)}
      </div>
      <Grill />
      {(seconds > 0 || cheer) && <div className="countdown" role="status">{seconds || 'ЖАРИМ!'}</div>}
    </section>}
    {room && phase === 'finished' && <section className="awards">
      <Garland />
      <div className="confetti" aria-hidden="true">{Array.from({ length: 24 }, (_, i) =>
        <i key={i} style={{ left: (i * 37 % 98) + '%', animationDelay: i % 7 * 0.12 + 's' }} />)}</div>
      <p className="tag">Итоги раунда</p><h1>Победители</h1>
      {room.leaders.some(player => player.place) ? <div className="podium">
        {room.leaders.filter(player => player.place && player.place <= 3).map(player =>
          <article className={'panel medal medal-' + player.place} key={player.id}>
            <span className="place">{player.place}</span><h2>{player.name}</h2>
            <Skewer taps={player.taps} target={room.target} /><p>{player.taps} / {room.target}</p>
          </article>)}
      </div> : <p className="subtitle">В этом раунде никто не успел приготовить шашлык.</p>}
      <details className="panel table-details"><summary>Итоговая таблица</summary>
        <Results players={room.results ?? []} target={room.target} />
      </details>
    </section>}
  </Layout>;
}

function GuestRound({ session, snapshot, phase, seconds, cheer, connected }: {
  session: Session; snapshot: GuestSnapshot; phase: Phase; seconds: number; cheer: boolean; connected: boolean;
}) {
  const { target } = snapshot;
  const { local, place, offline, tap } = useGuestProgress(session, snapshot, phase, connected);
  const [results, setResults] = useState<ScreenSnapshot>();
  const [resultsError, setResultsError] = useState('');
  const [loading, setLoading] = useState(false);

  async function loadResults() {
    setLoading(true);
    setResultsError('');
    try { setResults(await api<ScreenSnapshot>('/' + session.code + '/screen')); }
    catch (error) { setResultsError(errorText(error)); }
    finally { setLoading(false); }
  }

  const waiting = phase === 'lobby';
  const ended = phase === 'finished';
  const done = place !== null;
  const playable = phase === 'playing' && local < target && !done;
  const title = waiting ? 'Вы в игре!' : done ? 'Шашлык готов!' : ended ? 'Раунд завершён' : 'Жарь шашлык!';
  const hint = waiting ? 'Ждём, когда ведущий начнёт раунд' : done ? 'Ваше место — ' + place
    : ended ? 'Не закончил · ' + doneness(local, target).toLowerCase()
    : seconds ? 'Приготовьтесь тапать' : local === target ? 'Подтверждаем результат…' : 'Тапайте по мангалу';
  return <div className="guest-round">
    <p className="tag guest-name">{snapshot.player.name} · {session.code}</p>
    <h1>{title}</h1>
    {(!connected || offline) && <p className="notice" role="status">Переподключаемся…</p>}
    <div className={'guest-counter' + (waiting ? ' is-hidden' : '')}><strong>{local}</strong> / {target}</div>
    <button className="tap-area" type="button" aria-disabled={!playable}
      onClick={() => { if (playable) tap(); }} aria-label="Жарить шашлык">
      <Skewer taps={local} target={target} />
      <div className="heat-flash" key={local} data-active={local > 0 && playable} />
      <Grill />
      {(seconds > 0 || cheer) && <span className="guest-countdown">{seconds || 'ЖАРИМ!'}</span>}
    </button>
    {!waiting && <Progress taps={local} target={target} />}
    <p className="guest-hint" role="status">{hint}</p>
    {ended && (results?.roundId === snapshot.roundId
      ? <Results players={results.results ?? []} target={target} />
      : <button className="button secondary" disabled={loading} onClick={() => void loadResults()}>Итоговая таблица</button>)}
    {resultsError && <p className="notice">{resultsError}</p>}
  </div>;
}

function Guest({ code }: { code: string }) {
  const key = (isCloud ? 'dinner-cloud:guest:' : 'shashlyk:guest:') + code;
  const [session, setSession] = useState(() => getSession(key));
  const [name, setName] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const { state, error } = useRoom<GuestSnapshot>(session && '/' + code + '/guest', session?.token, 850);
  const { phase, seconds, cheer } = usePhase(state);

  useEffect(() => {
    if (!(error instanceof ApiError) || ![401, 404].includes(error.status)) return;
    storeSession(key, null);
    setSession(null);
    setFailure(error.message);
  }, [error, key]);

  async function join(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFailure('');
    try {
      const joined = await api<Session>('/' + code + '/join', undefined, { name });
      storeSession(key, joined);
      setSession(joined);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  return <Layout mode="guest">
    {!session ? <section className="panel join-panel">
      <p className="tag">Комната {code}</p><h1>Кто жарит?</h1>
      <form onSubmit={event => void join(event)}>
        <label htmlFor="name">Ваше имя</label>
        <input id="name" autoComplete="nickname" placeholder="Например, Алия" value={name} onChange={event => setName(event.target.value)} maxLength={32} required />
        <button className="button primary" disabled={busy || !name.trim()}>Войти в игру</button>
      </form>
      {failure && <p className="notice" role="alert">{failure}</p>}
    </section> : state && phase
      ? <GuestRound key={state.snapshot.roundId} session={session} snapshot={state.snapshot} phase={phase} seconds={seconds} cheer={cheer} connected={!error} />
      : <Connection error={error} loading />}
  </Layout>;
}

function Home() {
  const [code, setCode] = useState('');
  return <Layout mode="landing"><section className="hero">
    <h1 className="game-title">Новогодний <em>Ужин</em></h1>
    <p className="subtitle">Разогрей мангал. Кто первым приготовит шашлык?</p>
    <div className="hero-grill"><Skewer taps={100} /><Grill /></div>
    <div className="home-actions">
      <a className="button primary" href="/host">Пульт ведущего</a>
      <form onSubmit={event => { event.preventDefault(); location.assign('/join/' + code); }}>
        <input aria-label="Код комнаты" placeholder="Код комнаты" autoCapitalize="characters" maxLength={5} pattern="[A-Z2-9]{5}" required value={code}
          onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))} />
        <button className="button secondary">Войти</button>
      </form>
    </div>
  </section></Layout>;
}

const path = location.pathname.replace(/\/+$/, '');
const match = /^\/(join|screen)\/([A-Z2-9]{5})$/i.exec(path);
const app = path === '/host' ? (isCloud ? <CloudHost /> : <Host />) : match
  ? match[1].toLowerCase() === 'join' ? <Guest code={match[2].toUpperCase()} /> : <Screen code={match[2].toUpperCase()} />
  : path === '' ? <Home /> : <Layout><h1>Страница не найдена</h1><a href="/">На главную</a></Layout>;
createRoot(document.getElementById('root')!).render(app);
