import { type FormEvent, type PointerEvent, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import QRCode from 'qrcode';
import { ApiError, api, errorText, getSession, storeSession, usePhase, useRoom } from './client';
import { adminAccess, adminClient, isCloud } from './supabase';
import { HostAuth } from './host-auth';
import { prepareGameAudio, useGameAudio } from './game-audio';
import { Intro, shouldShowIntro } from './intro';
import { useGuestProgress } from './guest-progress';
import { DEFAULT_TARGET, MAX_PLAYERS, MAX_TARGET, type GuestSnapshot, type HostSnapshot, type Phase, type Player, type ScreenSnapshot, type Session } from './protocol';
import { avatar, CookingStage, doneness, DonenessSteps, FeastTable, FoodFloat, FoodRain, Garland, Grill, Progress, Results, Skewer, TAP_FOODS, Winter } from './scene';
import './styles.css';

const hostKey = isCloud ? 'dinner-cloud:host' : 'shashlyk:host';
const labels: Record<Phase, string> = {
  lobby: 'Лобби', countdown: 'Обратный отсчёт', playing: 'Идёт раунд', finished: 'Итоги раунда',
};

function Brand() {
  return <a className="brand" href="/" aria-label="Новогодний Ужин, главная">
    <span className="brand-mark" aria-hidden="true">✦</span>
    <span className="brand-name">Новогодний <span>Ужин</span></span>
  </a>;
}

function FoodRow({ items = ['🍖', '🍊', '🥟', '🍇', '🍗', '🎄'] }: { items?: string[] }) {
  return <div className="food-row" aria-hidden="true">{items.map((icon, i) => <span key={i}>{icon}</span>)}</div>;
}

function Layout({ children, mode = '' }: { children: React.ReactNode; mode?: string }) {
  const centered = mode === 'account' || mode === 'landing';
  return <>
    <Winter showcase={mode === 'landing' || mode === 'screen-lobby'} centered={centered} />
    <div className={'layout ' + mode}>
      <header className="site-header"><Brand /></header>
      <main><FoodFloat />{children}</main>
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

function Invite({ code, showCode = true }: { code: string; showCode?: boolean }) {
  const url = useInvitation(code);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    let active = true;
    setQr('');
    void QRCode.toDataURL(url, { margin: 4, width: 640, color: { dark: '#142a24', light: '#fff8e9' } })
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
    {showCode && <><p className="tag">Вход в игру</p><div className="room-code">{code}</div></>}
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

const confirmationLinkError = new URLSearchParams(location.hash.slice(1)).has('error')
  || new URLSearchParams(location.search).has('error');

function CloudHost() {
  const [userId, setUserId] = useState<string | null>();
  const [access, setAccess] = useState<{ userId: string; allowed?: boolean; error?: unknown }>();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const { data } = adminClient!.auth.onAuthStateChange((_event, session) => setUserId(session?.user.id ?? null));
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    setAccess(undefined);
    void adminAccess(controller.signal).then(allowed => {
      if (!controller.signal.aborted) setAccess({ userId, allowed });
    }).catch(error => {
      if (!controller.signal.aborted) setAccess({ userId, error });
    });
    return () => controller.abort();
  }, [userId, retry]);

  if (userId === null) return <Layout mode="account"><HostAuth linkError={confirmationLinkError} /></Layout>;
  if (!userId || access?.userId !== userId) {
    return <Layout mode="account"><section className="panel account-card"><Connection error={undefined} loading /></section></Layout>;
  }
  if (access.allowed) return <Host key={userId} sessionKey={hostKey + ':' + userId} />;
  return <Layout mode="account"><section className="panel account-card">
    <span className="account-symbol" aria-hidden="true">🔑</span>
    <h1>{access.error ? 'Проверка доступа' : 'Подтвердите email'}</h1>
    {access.error ? <Connection error={access.error} />
      : <p className="subtitle">Для создания комнат войдите с подтверждённым email.</p>}
    <div className="account-actions">
      <button className="button primary" onClick={() => setRetry(value => value + 1)}>Проверить доступ</button>
      <button className="button secondary" onClick={() => void adminClient!.auth.signOut({ scope: 'local' })}>Выйти</button>
    </div>
  </section></Layout>;
}

function Host({ sessionKey = hostKey }: { sessionKey?: string }) {
  const [session, setSession] = useState(() => getSession(sessionKey));
  const [targetDraft, setTargetDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [removeFailure, setRemoveFailure] = useState('');
  const { state, error, accept } = useRoom<HostSnapshot>(session && '/' + session.code + '/host', session?.token, 700);
  const { phase, seconds } = usePhase(state);
  const room = state?.snapshot;
  const targetInput = targetDraft ?? String(room?.target ?? DEFAULT_TARGET);
  const target = Number(targetInput);
  const validTarget = Number.isInteger(target) && target >= 1 && target <= MAX_TARGET;

  async function create() {
    setBusy(true);
    setFailure('');
    try {
      const created = await api<Session>('', undefined, {});
      storeSession(sessionKey, created);
      setSession(created);
      setTargetDraft(undefined);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  async function removePlayer(player: Player) {
    if (!session || !room || busy || !window.confirm('Удалить игрока «' + player.name + '» из этого раунда?')) return;
    setBusy(true);
    setRemoveFailure('');
    try {
      accept(await api<HostSnapshot>('/' + session.code + '/kick', session.token, {
        roundId: room.roundId, playerId: player.id,
      }));
    } catch (error) { setRemoveFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  async function change(action: 'start' | 'end' | 'reset') {
    if (!session || !room || (action === 'start' && !validTarget)) return;
    setBusy(true);
    setFailure('');
    try {
      accept(await api<HostSnapshot>('/' + session.code + '/' + action, session.token, {
        roundId: room.roundId, ...(action === 'start' && { target }),
      }));
      setTargetDraft(undefined);
      setRemoveFailure('');
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  if (!session || error instanceof ApiError && [403, 404].includes(error.status)) {
    return <Layout mode="account"><section className="panel host-welcome">
      <FoodRow />
      <span className="account-symbol" aria-hidden="true">🔥</span>
      <p className="tag">Пульт ведущего</p>
      <h1>Начнём <em>ужин</em></h1>
      <p className="subtitle">Создайте комнату, чтобы получить QR-код для гостей и открыть экран проектора.</p>
      <div className="host-actions">
        <button className="button primary" onClick={() => void create()} disabled={busy}>Создать комнату</button>
        {isCloud && <button className="button secondary" onClick={() => void adminClient!.auth.signOut({ scope: 'local' })}>Выйти</button>}
      </div>
      {failure && <p className="notice" role="alert">{failure}</p>}
    </section></Layout>;
  }

  return <Layout mode="host">
    <div className="head-row">
      <div><p className="tag">Пульт ведущего</p><h1>Комната <em>{session.code}</em></h1></div>
      <div className="host-actions">
        <a className="button primary" href={'/screen/' + session.code} target="_blank" rel="noreferrer">Большой QR и проектор ↗</a>
        {isCloud && <button className="button secondary" onClick={() => void adminClient!.auth.signOut({ scope: 'local' })}>Выйти</button>}
      </div>
    </div>
    <Connection error={error} loading={!room} />
    {room && phase && <>
      <dl className="host-stats">
        <div className="panel host-stat"><span className="stat-icon" aria-hidden="true">👥</span><dt>Гостей в комнате</dt><dd>{room.count}<span> / {MAX_PLAYERS}</span></dd></div>
        <div className="panel host-stat"><span className="stat-icon" aria-hidden="true">🎯</span><dt>Цель раунда</dt><dd>{phase === 'lobby' && validTarget ? target : room.target}<span> тапов</span></dd></div>
        <div className="panel host-stat"><span className="stat-icon" aria-hidden="true">🍖</span><dt>Шашлыков готово</dt><dd>{room.finished}</dd></div>
      </dl>
      <div className="host-grid">
        <section className="panel host-invite">
          <h2><span aria-hidden="true">📲</span> Приглашение гостей</h2>
          <p className="muted">Гости могут отсканировать QR-код или открыть ссылку.</p>
          <Invite code={room.code} showCode={false} />
        </section>
        <div className="host-stack">
          <section className="panel controls">
            <div className="panel-heading">
              <h2>{phase === 'countdown' ? 'Старт через ' + seconds : phase === 'playing' ? 'Управление раундом' : phase === 'finished' ? 'Раунд завершён' : 'Настройки раунда'}</h2>
              <span className="phase-badge" data-phase={phase}>{labels[phase]}</span>
            </div>
            {phase === 'lobby' && <form className="round-form" onSubmit={event => { event.preventDefault(); void change('start'); }}>
              <label htmlFor="round-target">Тапов до победы</label>
              <input id="round-target" type="number" inputMode="numeric" min={1} max={MAX_TARGET} step={1} required
                value={targetInput} onChange={event => setTargetDraft(event.target.value)} />
              <div className="target-presets" role="group" aria-label="Быстрый выбор цели">
                {[50, 100, 150, 300].map(value => <button key={value} type="button" aria-pressed={target === value}
                  onClick={() => setTargetDraft(String(value))}>{value}</button>)}
              </div>
              <button className="button primary" disabled={busy || Boolean(error) || room.count === 0 || !validTarget}>Начать раунд</button>
              {room.count === 0 && <p className="muted">Старт доступен, когда подключится первый гость.</p>}
            </form>}
            {(phase === 'playing' || phase === 'countdown') &&
              <button className="button secondary" disabled={busy || Boolean(error)} onClick={() => void change('end')}>Завершить раунд</button>}
            {phase === 'finished' &&
              <button className="button primary" disabled={busy || Boolean(error)} onClick={() => void change('reset')}>Новый раунд</button>}
            {failure && <p className="notice" role="alert">{failure}</p>}
          </section>
          <section className="panel host-roster">
            <h2>{phase === 'lobby' ? '🧑‍🍳 Гости' : phase === 'finished' ? '🏆 Результаты' : '🔥 Ход раунда'}</h2>
            {phase === 'lobby'
              ? room.count ? <ul className="guest-list">{room.players.map(player => <li key={player.id}>
                  <span><span className="chip-avatar" aria-hidden="true">{avatar(player.id)}</span>{player.name}</span>
                  <button className="remove-player" type="button" aria-label={'Удалить ' + player.name} disabled={busy || Boolean(error)}
                    onClick={() => void removePlayer(player)}>Удалить</button>
                </li>)}</ul>
                : <p className="muted">Пока никто не подключился.</p>
              : <Results players={room.players} target={room.target} live={phase !== 'finished'}
                  onRemove={phase !== 'finished' ? removePlayer : undefined} removeDisabled={busy || Boolean(error)} />}
            {removeFailure && <p className="notice" role="alert">{removeFailure}</p>}
          </section>
        </div>
      </div>
    </>}
  </Layout>;
}

function SoundButton({ enabled, toggle }: { enabled: boolean; toggle: () => void }) {
  return <button className="button secondary sound-button" type="button" onClick={toggle} aria-pressed={enabled}>
    <span aria-hidden="true">{enabled ? '♫' : '♪'}</span> {enabled ? 'Звук включён' : 'Включить звук'}
  </button>;
}

function Screen({ code }: { code: string }) {
  const { state, error } = useRoom<ScreenSnapshot>('/' + code + '/screen', undefined, isCloud ? 650 : 240);
  const { phase, seconds, cheer } = usePhase(state);
  const room = state?.snapshot;
  const resultPlayers = room?.results ?? [];
  const winner = resultPlayers.some(player => player.place === 1);
  const sound = useGameAudio(phase, seconds, winner);
  const best = room ? Math.max(0, ...room.leaders.map(player => player.taps)) : 0;
  return <Layout mode={phase === "lobby" ? "screen-lobby" : "screen"}>
    <Connection error={error} loading={!room} />
    {room && phase === 'lobby' && <div className="lobby-split">
      <section className="cover lobby-cover"><div className="cover-copy">
        <h1 className="game-title">Новогодний <em>Ужин</em></h1>
        <p className="subtitle">Сканируйте QR-код и присоединяйтесь! Кто первым дожарит шашлык, тот накроет праздничный стол.</p>
        <div className="lobby-actions">
          <div className="pill pill-hot"><b>{room.count}</b> / {MAX_PLAYERS} игроков</div>
          <div className="pill"><b>{room.target}</b> тапов до победы</div>
          <SoundButton enabled={sound.enabled} toggle={sound.toggle} />
        </div>
        <FeastTable />
      </div></section>
      <div className="panel lobby-invite"><Invite code={code} /></div>
    </div>}
    {room && (phase === 'countdown' || phase === 'playing') && <section className="live-screen">
      <header className="live-heading">
        <div><p className="tag">Комната {code}</p><h1>{seconds ? 'Готовимся' : <>Жарим <em>шашлык</em></>}</h1></div>
        <div className="live-actions">
          <div className="pill pill-hot live-count"><b>{room.target}</b> тапов до победы</div>
          <div className="pill"><b>{room.count}</b> у мангалов</div>
          <SoundButton enabled={sound.enabled} toggle={sound.toggle} />
        </div>
      </header>
      <div className="live-board">
        <CookingStage players={room.leaders} target={room.target} active={phase === 'playing'} />
        <section className="standings-panel panel" aria-label="Лидеры раунда">
          <h2><span aria-hidden="true">🏁</span> Лидеры</h2>
          <div className="leaders">
            {room.leaders.map((player, index) => {
              const rank = player.place ?? index + 1;
              return <article className="leader" data-rank={rank} key={player.id}>
                <span className="leader-place">{rank}</span>
                <span className="leader-avatar" aria-hidden="true">{avatar(player.id)}</span>
                <div className="leader-info">
                  <strong>{player.name}</strong>
                  <div className="lane" aria-hidden="true"><i style={{ width: Math.min(100, player.taps / room.target * 100) + '%' }} /></div>
                  <small>{player.taps} / {room.target} · {doneness(player.taps, room.target)}</small>
                </div>
                <Skewer taps={player.taps} target={room.target} mini />
              </article>;
            })}
            {room.leaders.length === 0 && <p className="muted">Ждём первых тапов…</p>}
          </div>
        </section>
      </div>
      <section className="panel live-feast"><FeastTable fill={best / room.target} caption /></section>
      {(seconds > 0 || cheer) && <div className="countdown" role="status">
        <span key={seconds || 'go'}>{seconds || 'ЖАРИМ!'}</span>
        {cheer && <FoodRain count={24} />}
      </div>}
    </section>}
    {room && phase === 'finished' && winner && <FoodRain key={'rain:' + room.roundId} count={36} />}
    {room && phase === 'finished' && <section className="awards" key={room.roundId} data-victory={winner}>
      <Garland />
      <div className="awards-heading">
        <h1>{winner ? <>Победители <em>ужина</em></> : 'Итоги раунда'}</h1>
        <SoundButton enabled={sound.enabled} toggle={sound.toggle} />
      </div>
      {winner ? <div className="podium">
        {resultPlayers.slice(0, 3).map((player, index) => {
          const place = index + 1;
          return <article className={'panel medal medal-' + place} key={player.id} aria-label={place + '-е место'}>
            {place === 1 && <span className="crown" aria-hidden="true">👑</span>}
            <span className="place">{place}</span>
            <span className="medal-avatar" aria-hidden="true">{avatar(player.id)}</span>
            <h2>{player.name}</h2>
            <div className="plate"><Skewer taps={player.taps} target={room.target} /></div>
            <p>{player.taps} / {room.target} тапов</p>
          </article>;
        })}
      </div> : <p className="subtitle">В этом раунде никто не достиг цели.</p>}
      {winner && <div className="panel awards-feast"><FeastTable /></div>}
      <section className="panel table-details"><h2>Итоговая таблица</h2>
        <Results players={resultPlayers} target={room.target} />
      </section>
    </section>}
  </Layout>;
}

type Burst = { id: number; x: number; y: number; icon: string; drift: number };

function heatLabel(heat: number) {
  if (heat >= 9) return 'ОГОНЬ!';
  if (heat >= 6) return 'Жара!';
  if (heat >= 3) return 'Разгорается';
  return 'Угли';
}

function GuestRound({ session, snapshot, phase, seconds, cheer, connected, onFinish, refresh }: {
  session: Session; snapshot: GuestSnapshot; phase: Phase; seconds: number; cheer: boolean; connected: boolean;
  onFinish: (snapshot: GuestSnapshot) => void; refresh: () => void;
}) {
  const { target } = snapshot;
  const { local, place, offline, tap } = useGuestProgress(session, snapshot, phase, connected, onFinish, refresh);
  const sound = useGameAudio(phase, seconds, (snapshot.player.place ?? place) === 1, true);
  const [results, setResults] = useState<ScreenSnapshot>();
  const [resultsError, setResultsError] = useState('');
  const [loading, setLoading] = useState(false);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const [heat, setHeat] = useState(0);
  const burstId = useRef(0);
  const tapTimes = useRef<number[]>([]);

  useEffect(() => {
    if (!heat) return;
    const timer = window.setTimeout(() => {
      const now = performance.now();
      tapTimes.current = tapTimes.current.filter(time => now - time < 1000);
      setHeat(tapTimes.current.length);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [heat]);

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
  const stage = doneness(local, target);
  const mascot = avatar(snapshot.player.id);
  const title = waiting ? 'Вы в игре!' : done ? 'Шашлык готов!' : ended ? 'Раунд завершён' : 'Жарь шашлык!';
  const hint = waiting ? 'Ждём, когда ведущий начнёт раунд' : done ? 'Ваше место — ' + place
    : ended ? 'Не закончил · ' + stage.toLowerCase()
    : seconds ? 'Приготовьтесь тапать' : local === target ? 'Подтверждаем результат…' : 'Можно тапать двумя пальцами';

  function registerTap(x = 50, y = 42) {
    if (!playable || !tap()) return;
    sound.tap();
    const now = performance.now();
    tapTimes.current = [...tapTimes.current.filter(time => now - time < 1000), now];
    setHeat(tapTimes.current.length);
    const id = ++burstId.current;
    setBursts(list => [...list.slice(-11), { id, x, y, icon: TAP_FOODS[id % TAP_FOODS.length], drift: (id * 37 % 70) - 35 }]);
  }

  function pointerTap(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const box = event.currentTarget.getBoundingClientRect();
    registerTap((event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100);
  }

  return <>{done && <FoodRain count={place === 1 ? 30 : 16} />}<div className="guest-round" data-phase={phase} data-done={done}>
    <p className="tag guest-name"><span className="guest-mascot" aria-hidden="true">{mascot}</span> {snapshot.player.name} · {session.code}</p>
    <h1>{title}</h1>
    {(!connected || offline) && <p className="notice" role="status">Переподключаемся…</p>}
    {waiting ? <p className="guest-mascot-note">Ваш талисман на мангале: <span aria-hidden="true">{mascot}</span></p>
      : <div className="guest-counter"><strong key={local}>{local}</strong> / {target}</div>}
    <button className="tap-area" type="button" aria-disabled={!playable} data-heat={heat >= 9 ? 3 : heat >= 6 ? 2 : heat >= 3 ? 1 : 0}
      onPointerDown={pointerTap}
      onClick={event => { if (event.detail === 0) registerTap(); }}
      onContextMenu={event => { if (playable) event.preventDefault(); }}
      aria-label="Жарить шашлык">
      {phase === 'playing' && !done && <span className="heat-meter" aria-hidden="true">
        <span className="heat-label">🔥 {heatLabel(heat)}</span>
        <span className="heat-bar"><i style={{ width: Math.min(100, heat / 12 * 100) + '%' }} /></span>
      </span>}
      {phase === 'playing' && local > 0 && !done && <span className="milestone" key={stage} aria-hidden="true">{stage}!</span>}
      <Skewer taps={local} target={target} />
      <div className="heat-flash" key={local} data-active={local > 0 && playable} />
      <Grill active={phase === 'playing' && !done} roast={local / target} />
      {bursts.map(burst => <span className="tap-burst" key={burst.id} aria-hidden="true"
        style={{ left: burst.x + '%', top: burst.y + '%', '--drift': burst.drift + 'px' } as React.CSSProperties}
        onAnimationEnd={() => setBursts(list => list.filter(item => item.id !== burst.id))}>
        <b>+1</b><span>{burst.icon}</span>
      </span>)}
      {(seconds > 0 || cheer) && <span className="guest-countdown" data-go={!seconds} key={seconds || 'go'}>{seconds || 'ЖАРИМ!'}</span>}
    </button>
    {!waiting && <><Progress taps={local} target={target} /><DonenessSteps taps={local} target={target} /></>}
    {!waiting && <FeastTable fill={local / target} caption />}
    <div className="guest-feedback">
      <p className="guest-hint" role="status">{hint}</p>
      <SoundButton enabled={sound.enabled} toggle={sound.toggle} />
    </div>
    {ended && (results?.roundId === snapshot.roundId
      ? <Results players={results.results ?? []} target={target} />
      : <button className="button secondary" disabled={loading} onClick={() => void loadResults()}>Итоговая таблица</button>)}
    {resultsError && <p className="notice">{resultsError}</p>}
  </div></>;
}

function Guest({ code }: { code: string }) {
  const key = (isCloud ? 'dinner-cloud:guest:' : 'shashlyk:guest:') + code;
  const [session, setSession] = useState(() => getSession(key));
  const [name, setName] = useState('');
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const { state, error, accept, refresh } = useRoom<GuestSnapshot>(session && '/' + code + '/guest', session?.token, 850);
  const { phase, seconds, cheer } = usePhase(state);

  useEffect(() => {
    if (!(error instanceof ApiError) || ![401, 404, 410].includes(error.status)) return;
    if (error.status !== 410) storeSession(key, null);
    setSession(null);
    setFailure(error.message);
  }, [error, key]);

  async function join(event: FormEvent) {
    event.preventDefault();
    prepareGameAudio();
    setBusy(true);
    setFailure('');
    try {
      const joined = await api<Session>('/' + code + '/join', getSession(key)?.token, { name });
      storeSession(key, joined);
      setSession(joined);
    } catch (error) { setFailure(errorText(error)); }
    finally { setBusy(false); }
  }

  return <Layout mode="guest">
    {!session ? <section className="panel join-panel">
      <FoodRow items={['🍖', '🍊', '🥟', '🍇', '🍗']} />
      <p className="tag">Комната {code}</p><h1>Кто жарит?</h1>
      <form onSubmit={event => void join(event)}>
        <label htmlFor="name">Ваше имя</label>
        <input id="name" autoComplete="nickname" placeholder="Например, Алия" value={name} onChange={event => setName(event.target.value)} maxLength={32} required />
        <button className="button primary" disabled={busy || !name.trim()}>Войти в игру</button>
      </form>
      {failure && <p className="notice" role="alert">{failure}</p>}
    </section> : state && phase
      ? <GuestRound key={state.snapshot.roundId} session={session} snapshot={state.snapshot} phase={phase} seconds={seconds} cheer={cheer} connected={!error} onFinish={accept} refresh={refresh} />
      : <Connection error={error} loading />}
  </Layout>;
}

function Home() {
  const [code, setCode] = useState('');
  const [showIntro, setShowIntro] = useState(shouldShowIntro);
  if (showIntro) return <Intro onComplete={() => setShowIntro(false)} />;
  return <Layout mode="landing"><section className="panel home-menu">
    <FoodRow />
    <div className="menu-ornament" aria-hidden="true"><span>🍖</span></div>
    <h1 className="game-title">Новогодний <em>Ужин</em></h1>
    <p className="subtitle">Кто первым приготовит шашлык к праздничному столу?</p>
    <div className="home-skewer" aria-hidden="true"><Skewer taps={1} target={1} /></div>
    <div className="home-actions">
      <form onSubmit={event => { event.preventDefault(); location.assign('/join/' + code); }}>
        <label htmlFor="room-code">Код комнаты</label>
        <div className="home-join">
          <input id="room-code" placeholder="ABCDE" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            maxLength={5} pattern="[A-Z2-9]{5}" required value={code}
            onChange={event => setCode(event.target.value.toUpperCase().replace(/[^A-Z2-9]/g, ''))} />
          <button className="button primary">Играть 🔥</button>
        </div>
      </form>
      <a className="button secondary" href="/host">Войти ведущему <span aria-hidden="true">→</span></a>
    </div>
    <button className="text-button replay-intro" type="button" onClick={() => setShowIntro(true)}>
      ▶ Смотреть интро
    </button>
  </section></Layout>;
}

const path = location.pathname.replace(/\/+$/, '');
const match = /^\/(join|screen)\/([A-Z2-9]{5})$/i.exec(path);
const app = path === '/host' ? (isCloud ? <CloudHost /> : <Host />) : match
  ? match[1].toLowerCase() === 'join' ? <Guest code={match[2].toUpperCase()} /> : <Screen code={match[2].toUpperCase()} />
  : path === '' ? <Home /> : <Layout><h1>Страница не найдена</h1><a href="/">На главную</a></Layout>;
createRoot(document.getElementById('root')!).render(app);
