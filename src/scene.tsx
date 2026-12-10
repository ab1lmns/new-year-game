import type { CSSProperties } from 'react';
import type { Player } from './protocol';

const snow = Array.from({ length: 32 }, (_, i) => ({
  left: ((i * 37 + 9) % 101) + '%',
  top: ((i * 17 + 5) % 78) + '%',
  '--size': (i % 3 + 2) + 'px',
  '--speed': (i % 6 + 6) + 's',
  animationDelay: -(i % 8) + 's',
}) as CSSProperties);

/** Dishes that appear on the festive table as the skewer cooks. */
export const FEAST = [
  { icon: '🫓', name: 'Лепёшка' }, { icon: '🥗', name: 'Оливье' }, { icon: '🍊', name: 'Мандарины' },
  { icon: '🥟', name: 'Манты' }, { icon: '🍅', name: 'Помидоры' }, { icon: '🍇', name: 'Виноград' },
  { icon: '🍗', name: 'Курица' }, { icon: '🌽', name: 'Кукуруза' }, { icon: '🍎', name: 'Яблоки' },
  { icon: '🫖', name: 'Чай' }, { icon: '🍰', name: 'Торт' }, { icon: '🍖', name: 'Шашлык' },
];

export const TAP_FOODS = ['🍖', '🍖', '🥩', '🍗', '🌽', '🍅', '🫑', '🧅', '🍄', '🍊', '🌶️', '🥔'];
const AVATARS = ['🥙', '🍊', '🍗', '🌽', '🍅', '🫑', '🍄', '🧅', '🥩', '🍖', '🥟', '🍇', '🍎', '🍐', '🥕', '🍆', '🥒', '🌶️', '🧀', '🥐'];

/** A stable food mascot for each player. */
export function avatar(id: string) {
  let hash = 7;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return AVATARS[Math.abs(hash) % AVATARS.length];
}

export function Winter({ showcase = false, centered = false }: { showcase?: boolean; centered?: boolean }) {
  return <div className="winter" data-showcase={showcase} data-centered={centered} aria-hidden="true">
    <div className="winter-glow" />
    {snow.map((style, i) => <span className="snow" style={style} key={i} />)}
  </div>;
}

const floating = ['🍊', '🍖', '🎄', '🍇', '🥟', '🍎', '⭐', '🍗', '🌽', '🍊', '🎁', '🍅'];
/** Food drifting softly in the background of the game screens. */
export function FoodFloat() {
  return <div className="food-float" aria-hidden="true">
    {floating.map((icon, i) => <span key={i} style={{
      left: ((i * 41 + 4) % 96) + '%', top: ((i * 29 + 8) % 88) + '%',
      '--drift': (i % 5 + 9) + 's', '--tilt': ((i % 2 ? 1 : -1) * (8 + i % 4 * 5)) + 'deg',
      animationDelay: -(i * 1.7) + 's',
    } as CSSProperties}>{icon}</span>)}
  </div>;
}

export function Garland() {
  return <div className="garland" aria-hidden="true">
    {Array.from({ length: 23 }, (_, i) => <i key={i} style={{
      '--bulb': ['#ffcf5a', '#ff5d5d', '#5fe0a8', '#6fc3ff', '#ff9a3c'][i % 5], animationDelay: (i % 5) * .23 + 's',
    } as CSSProperties} />)}
  </div>;
}

export function Skewer({ taps = 0, target = 150, mini = false }: { taps?: number; target?: number; mini?: boolean }) {
  const fraction = Math.min(1, taps / target);
  return <div className={'skewer' + (mini ? ' skewer-mini' : '')} aria-hidden="true"
    style={{ '--rawness': 1 - fraction } as CSSProperties}>
    <img src="/images/shashlik-skewer.webp" alt="" draggable="false" />
  </div>;
}

const grillVeggies = ['🌽', '🍅', '🫑', '🧅', '🍄', '🌶️'];
export function Grill({ active = false, roast = 0 }: { active?: boolean; roast?: number }) {
  return <div className="grill" aria-hidden="true" data-hot={active} style={{ '--roast': Math.min(1, roast) } as CSSProperties}>
    <div className="grill-smoke"><i /><i /><i /></div>
    <div className="grill-sparks">{Array.from({ length: 9 }, (_, i) => <i key={i} />)}</div>
    <div className="grill-top"><div className="coals">
      {Array.from({ length: 11 }, (_, i) => <i key={i} />)}
    </div></div>
    <div className="grill-grate" />
    <div className="grill-veggies">{grillVeggies.map((icon, i) => <span key={i}>{icon}</span>)}</div>
    <div className="grill-flames"><i /><i /><i /><i /><i /></div>
    <div className="grill-front"><i /><i /><i /><i /><i /></div>
    <div className="grill-leg grill-left" /><div className="grill-leg grill-right" />
  </div>;
}

/** The holiday table: a dish appears for every step of progress. */
export function FeastTable({ fill = 1, caption = false }: { fill?: number; caption?: boolean }) {
  const served = Math.min(FEAST.length, Math.floor(Math.max(0, fill) * FEAST.length + 1e-9));
  return <div className="feast" aria-hidden={!caption}>
    {caption && <p className="feast-caption">
      Праздничный стол: <b>{served}</b> из {FEAST.length} блюд
    </p>}
    <div className="feast-table" aria-hidden="true">
      {FEAST.map((dish, i) => <span className="dish" data-served={i < served} key={dish.name}
        style={{ '--i': i } as CSSProperties} title={dish.name}>
        <b>{dish.icon}</b>
      </span>)}
    </div>
  </div>;
}

/** Food bursting across the screen at the start and at the finish. */
export function FoodRain({ count = 28 }: { count?: number }) {
  return <div className="food-rain" aria-hidden="true">
    {Array.from({ length: count }, (_, i) => <span key={i} style={{
      left: (i * 37 % 97) + '%', animationDelay: (i % 9) * .16 + 's',
      '--spin': (i % 2 ? 1 : -1) * (180 + i % 5 * 70) + 'deg', '--fall': (2.2 + i % 4 * .35) + 's',
    } as CSSProperties}>{i % 3 === 2 ? <i style={{ '--c': ['#ffcf5a', '#ff5d5d', '#5fe0a8', '#6fc3ff'][i % 4] } as CSSProperties} />
      : [...TAP_FOODS, '🍊', '🎄', '⭐'][i % 15]}</span>)}
  </div>;
}

const steps = [
  { label: 'Сырой', short: 'Сырой', icon: '🥩' }, { label: 'Разогревается', short: 'Греется', icon: '🔥' },
  { label: 'Жарится', short: 'Жарится', icon: '♨️' }, { label: 'Румянится', short: 'Румянится', icon: '🍖' },
  { label: 'Готов', short: 'Готов', icon: '🏆' },
];
export function DonenessSteps({ taps, target }: { taps: number; target: number }) {
  const current = steps.findIndex(step => step.label === doneness(taps, target));
  return <ol className="doneness-steps" aria-label={'Прожарка: ' + steps[current].label}>
    {steps.map((step, i) => <li key={step.label} data-state={i < current ? 'done' : i === current ? 'now' : 'next'}>
      <span aria-hidden="true">{step.icon}</span><small>{step.short}</small>
    </li>)}
  </ol>;
}

export function CookingStage({ players, target, active }: { players: Player[]; target: number; active: boolean }) {
  const player = players.find(player => player.place === null) ?? players[0];
  const taps = player?.taps ?? 0;
  return <section className="cooking-stage" aria-label="Мангал">
    <div className="cooking-visual" data-cooking={active}>
      <div className="heat-flash" key={player?.id + ':' + taps} data-active={active && taps > 0} />
      <div className="stage-skewer"><Skewer taps={taps} target={target} /></div>
      <Grill active={active} roast={taps / target} />
    </div>
    {player && <div className="stage-progress">
      <div className="stage-caption">
        <span className="stage-avatar" aria-hidden="true">{avatar(player.id)}</span>
        <div><span>Лидер · {doneness(taps, target)}</span><h2>{player.name}</h2></div>
        <strong>{taps} <small>/ {target}</small></strong>
      </div>
      <Progress taps={taps} target={target} />
      <DonenessSteps taps={taps} target={target} />
    </div>}
  </section>;
}

export function doneness(taps: number, target: number) {
  const completion = taps / target;
  if (completion >= 1) return 'Готов';
  if (completion >= 0.75) return 'Румянится';
  if (completion >= 0.35) return 'Жарится';
  if (completion > 0) return 'Разогревается';
  return 'Сырой';
}

export function Progress({ taps, target }: { taps: number; target: number }) {
  const fraction = Math.max(0, Math.min(1, taps / target));
  return <div className="progress" role="progressbar" aria-label="Прожарка" aria-valuemin={0} aria-valuemax={target}
    aria-valuenow={Math.min(taps, target)} style={{ '--p': fraction } as CSSProperties}>
    <i className="progress-fill" />
    <span className="progress-marker" aria-hidden="true">{fraction >= 1 ? '🏆' : '🔥'}</span>
  </div>;
}

export function Results({ players, target, live = false, onRemove, removeDisabled = false }: {
  players: Player[]; target: number; live?: boolean;
  onRemove?: (player: Player) => void; removeDisabled?: boolean;
}) {
  const ranked = !live && players.some(player => player.place !== null);
  return <div className="result-table">
    <table>
      <thead><tr><th>Место</th><th>Игрок</th><th>Тапы</th><th>Прожарка</th>{onRemove && <th>Действия</th>}</tr></thead>
      <tbody>{players.map((player, index) => {
        const place = player.place ?? (ranked ? index + 1 : null);
        return <tr key={player.id} data-place={player.place ?? undefined}>
          <td><span className="table-place">{place ? (place <= 3 && player.place ? ['🥇', '🥈', '🥉'][place - 1] : place) : '—'}</span></td>
          <td><span className="table-player"><span className="table-avatar" aria-hidden="true">{avatar(player.id)}</span>{player.name}</span></td>
          <td>{player.taps} / {target}</td>
          <td><Skewer taps={player.taps} target={target} mini />
            <small>{player.place ? 'Готов' : live ? doneness(player.taps, target) : 'Не закончил · ' + doneness(player.taps, target).toLowerCase()}</small>
          </td>
          {onRemove && <td><button className="remove-player" type="button" aria-label={'Удалить ' + player.name}
            disabled={removeDisabled} onClick={() => onRemove(player)}>Удалить</button></td>}
        </tr>;
      })}</tbody>
    </table>
  </div>;
}
