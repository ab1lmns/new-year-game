import type { CSSProperties } from 'react';
import type { Player } from './protocol';

const snow = Array.from({ length: 32 }, (_, i) => ({
  left: ((i * 37 + 9) % 101) + '%',
  top: ((i * 17 + 5) % 78) + '%',
  '--size': (i % 3 + 2) + 'px',
  '--speed': (i % 6 + 6) + 's',
  animationDelay: -(i % 8) + 's',
}) as CSSProperties);

export function Winter() {
  return <div className="winter" aria-hidden="true">
    <div className="moon" />
    <div className="ridge ridge-back" /><div className="ridge ridge-front" />
    <div className="trees">
      {[0, 1, 2, 3, 4, 5].map(i => <div key={i} className={'tree tree-' + i}>
        <b /><b /><b /><b /><i /><i /><i /><i /><i /><i />
      </div>)}
    </div>
    <div className="snowbank" />
    {snow.map((style, i) => <span className="snow" style={style} key={i} />)}
  </div>;
}

export function Garland() {
  return <div className="garland" aria-hidden="true">
    {Array.from({ length: 19 }, (_, i) => <i key={i} style={{ '--bulb': ['#f8bb68', '#db8365', '#8cccb9'][i % 3] } as CSSProperties} />)}
  </div>;
}

const raw = [222, 128, 113];
const cooked = [197, 98, 42];

export function Skewer({ taps = 0, target = 150, mini = false }: { taps?: number; target?: number; mini?: boolean }) {
  const fraction = Math.min(1, taps / target);
  const color = raw.map((component, i) => Math.round(component + (cooked[i] - component) * fraction)).join(' ');
  return <div className={'skewer' + (mini ? ' skewer-mini' : '')} aria-hidden="true"
    style={{ '--meat': color, '--sear': fraction } as CSSProperties}>
    <div className="skewer-rod" />
    <div className="skewer-pieces"><i /><b /><i /><b /><i /><b /><i /></div>
    <div className="skewer-handle" />
  </div>;
}

export function Grill() {
  return <div className="grill" aria-hidden="true">
    <div className="grill-smoke"><i /><i /><i /></div>
    <div className="grill-sparks">{Array.from({ length: 6 }, (_, i) => <i key={i} />)}</div>
    <div className="grill-top"><div className="coals">
      {Array.from({ length: 11 }, (_, i) => <i key={i} />)}
    </div></div>
    <div className="grill-front"><i /><i /><i /><i /><i /></div>
    <div className="grill-leg grill-left" /><div className="grill-leg grill-right" />
  </div>;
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

export function Results({ players, target, live = false }: { players: Player[]; target: number; live?: boolean }) {
  return <div className="result-table">
    <table>
      <thead><tr><th>Место</th><th>Игрок</th><th>Тапы</th><th>Прожарка</th></tr></thead>
      <tbody>{players.map(player => <tr key={player.id}>
        <td>{player.place ?? '—'}</td><td>{player.name}</td><td>{player.taps} / {target}</td>
        <td><Skewer taps={player.taps} target={target} mini />
          <small>{player.place ? 'Готов' : live ? doneness(player.taps, target) : 'Не закончил · ' + doneness(player.taps, target).toLowerCase()}</small>
        </td>
      </tr>)}</tbody>
    </table>
  </div>;
}
