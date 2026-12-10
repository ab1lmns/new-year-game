import type { CSSProperties } from 'react';
import type { Player } from './protocol';

const snow = Array.from({ length: 32 }, (_, i) => ({
  left: ((i * 37 + 9) % 101) + '%',
  top: ((i * 17 + 5) % 78) + '%',
  '--size': (i % 3 + 2) + 'px',
  '--speed': (i % 6 + 6) + 's',
  animationDelay: -(i % 8) + 's',
}) as CSSProperties);

export function Winter({ showcase = false, centered = false }: { showcase?: boolean; centered?: boolean }) {
  return <div className="winter" data-showcase={showcase} data-centered={centered} aria-hidden="true">
    <div className="winter-glow" />
    {snow.map((style, i) => <span className="snow" style={style} key={i} />)}
  </div>;
}

export function Garland() {
  return <div className="garland" aria-hidden="true">
    {Array.from({ length: 19 }, (_, i) => <i key={i} style={{ '--bulb': ['#f8bb68', '#db8365', '#8cccb9'][i % 3] } as CSSProperties} />)}
  </div>;
}

export function Skewer({ taps = 0, target = 150, mini = false }: { taps?: number; target?: number; mini?: boolean }) {
  const fraction = Math.min(1, taps / target);
  return <div className={'skewer' + (mini ? ' skewer-mini' : '')} aria-hidden="true"
    style={{ '--rawness': 1 - fraction } as CSSProperties}>
    <img src="/images/shashlik-skewer.webp" alt="" draggable="false" />
  </div>;
}

export function Grill({ active = false }: { active?: boolean }) {
  return <div className="grill" aria-hidden="true" data-hot={active}>
    <div className="grill-smoke"><i /><i /><i /></div>
    <div className="grill-sparks">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>
    <div className="grill-top"><div className="coals">
      {Array.from({ length: 11 }, (_, i) => <i key={i} />)}
    </div></div>
    <div className="grill-flames"><i /><i /><i /><i /><i /></div>
    <div className="grill-front"><i /><i /><i /><i /><i /></div>
    <div className="grill-leg grill-left" /><div className="grill-leg grill-right" />
  </div>;
}

export function CookingStage({ players, target, active }: { players: Player[]; target: number; active: boolean }) {
  const player = players.find(player => player.place === null) ?? players[0];
  const taps = player?.taps ?? 0;
  return <section className="cooking-stage" aria-label="Мангал">
    <div className="cooking-visual" data-cooking={active}>
      <div className="heat-flash" key={player?.id + ':' + taps} data-active={active && taps > 0} />
      <div className="stage-skewer"><Skewer taps={taps} target={target} /></div>
      <Grill active={active} />
    </div>
    {player && <div className="stage-progress">
      <div className="stage-caption">
        <div><span>{doneness(taps, target)}</span><h2>{player.name}</h2></div>
        <strong>{taps} <small>/ {target}</small></strong>
      </div>
      <Progress taps={taps} target={target} />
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
  return <progress className="progress" value={taps} max={target} aria-label="Прожарка" />;
}

export function Results({ players, target, live = false, onRemove, removeDisabled = false }: {
  players: Player[]; target: number; live?: boolean;
  onRemove?: (player: Player) => void; removeDisabled?: boolean;
}) {
  const ranked = !live && players.some(player => player.place !== null);
  return <div className="result-table">
    <table>
      <thead><tr><th>Место</th><th>Игрок</th><th>Тапы</th><th>Прожарка</th>{onRemove && <th>Действия</th>}</tr></thead>
      <tbody>{players.map((player, index) => <tr key={player.id}>
        <td>{player.place ?? (ranked ? index + 1 : '—')}</td><td>{player.name}</td><td>{player.taps} / {target}</td>
        <td><Skewer taps={player.taps} target={target} mini />
          <small>{player.place ? 'Готов' : live ? doneness(player.taps, target) : 'Не закончил · ' + doneness(player.taps, target).toLowerCase()}</small>
        </td>
        {onRemove && <td><button className="remove-player" type="button" aria-label={'Удалить ' + player.name}
          disabled={removeDisabled} onClick={() => onRemove(player)}>Удалить</button></td>}
      </tr>)}</tbody>
    </table>
  </div>;
}
