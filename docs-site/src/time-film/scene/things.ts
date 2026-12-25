/** What stands in the snow, at each moment: the tracks, the signs, the sled, the app, and what is said. */
import type { Group, Object3D } from 'three';
import type { V } from '../../film/look.ts';
import { fade, words } from '../../film/look.ts';
import { clamp, during, ease, win } from '../../film/math.ts';
import { EVENING, MIA, NIGHT, POLES, SLED, high } from '../../home-film/plan.ts';
import { helperOf } from '../../home-film/scene/helper.ts';
import { miaOf } from '../../home-film/scene/mia.ts';
import { ground, prints } from '../../home-film/scene/snow.ts';
import { board, pop, size } from '../../home-film/scene/stage.ts';
import { card, pole, screenOf, theSled } from '../../home-film/scene/things.ts';
import type { Tale } from '../moments.ts';
import { PRINTS, depth, helperAt, here, light, loaded, type Moment } from '../plan.ts';
import { NOW, T } from '../script.ts';

/** Draws one part as it is at a moment. `t` is the time of the film, and `clock` goes on for what moves by itself. */
export type Act = (moment: Moment, t: number, clock: number) => void;

export function tracks(to: Object3D): Act {
  ground(to);
  const set = prints(to, PRINTS);
  return (moment, t, clock) => PRINTS.forEach((_, i) => set(i, depth(i, moment), light(i, moment, t) * (0.93 + 0.07 * Math.sin(clock * 1.3 + i * 1.7))));
}

/** The first sentence of what the record says, on a card. */
const first = (says: string) => says.split('. ')[0]!.replace(/\.?$/, '.');
/** The way of the program is marked, so its poles are always there. In the app a pole comes only where the time stands. */
export function signs(to: Object3D, { steps, notTaken }: Tale): Act {
  const night = POLES.map(([x, z], i) => {
    const one = pole(to, x, z);
    const step = steps[EVENING.length + i];
    const { name, says } = step ?? { name: notTaken };
    return { sign: board(one, [name], [0, 1.5, 0.14], { high: 0.42, dark: true }), paper: says ? card(one, first(says), name) : undefined, step: EVENING.length + i };
  });
  const evening = EVENING.map(({ x, z }, i) => {
    const one = pole(to, x - 0.8, z - 1.9);
    const { name, by } = steps[i]!;
    board(one, [name], [0, 0.9, 0.14], { high: 0.44 }); // low, so that it does not stand before the screen
    // who acted, written on the snow
    const word = words(to, by!, 0.46, [x, high(x, z) + 0.3, z + 1.5], { color: '#ffffff' });
    word.rotation.x = -0.95;
    return { one, word };
  });
  return (moment) => {
    const near = (step: number) => here(step, moment.when) * (1 - moment.told);
    for (const { sign, paper, step } of night) {
      const much = paper ? near(step) : 0;
      size(sign, 1 - much);
      if (paper) size(paper, much);
    }
    evening.forEach(({ one, word }, i) => {
      size(one, near(i));
      fade(word, depth(i, moment) * 0.92);
    });
  };
}

export function sled(to: Object3D): Act {
  const parcel = theSled(to, SLED, 'NORTH');
  const { y } = parcel.position;
  return ({ when }) => {
    const u = loaded(when);
    parcel.visible = u > 0;
    parcel.scale.setScalar(Math.max(0.001, win(0, 0.3, u)));
    parcel.position.y = y + (1 - u) * 2.4;
  };
}

export function app(to: Object3D, tale: Tale): Act {
  const set = screenOf(to, tale);
  return ({ when }) => set(1, clamp(Math.floor(when + 0.5), 0, EVENING.length - 1));
}

/** Mia is there when the parcel is: she asks about it. */
export function mia(to: Object3D): Act {
  const set = miaOf(to);
  const at: V = [MIA.x - 0.4, high(MIA.x, MIA.z) + 3.55, MIA.z];
  const [asks, knows] = [board(to, ['I live in the South.', 'Why North?'], at, { tail: 0.3 }), board(to, ['Now I know why.'], at, { tail: 0.3 })];
  return ({ when, asks: there, knows: glad, wind, told }, t, clock) => {
    const now = there * ease.inOut(win(NOW - 0.2, NOW, when));
    set({ there: now, glad, shrugs: during(t, T.asks + 1, T.asks + 3.4, 0.5) * told, jumps: win(T.home + 0.4, T.home + 0.9, t), speaks: told > 0.5 && (during(t, T.asks + 1, T.asks + 2.4, 0.1) > 0.5 || during(t, T.home + 0.6, T.home + 1.8, 0.1) > 0.5) }, clock);
    size(asks, now * (1 - glad) * (1 - ease.inOut(win(0, 0.2, wind))) * (told > 0.5 ? pop(t, T.asks + 1.1, T.title) : 1));
    size(knows, now * glad);
  };
}

/** The one who finds out. Without a record it has no track to look at, so it has only questions. */
export function helper(to: Object3D): Act {
  const set = helperOf(to);
  const asks: readonly (readonly [Group, number, number])[] = [[-1.9, 0.9], [0.1, 1.55], [2, 0.8]].map(([x, y]) => [board(to, ['?'], [0, 0, 0], { high: 0.62, dark: true }), x!, y!] as const);
  let was: readonly [x: number, y: number, clock: number] | undefined;
  return (moment, t, clock) => {
    const { x, y, z, lost, looks } = helperAt(moment, t);
    const passed = was ? clock - was[2] : 0;
    const [dx, dy] = was && passed > 0 ? [(x - was[0]) / passed, (y - was[1]) / passed] : [0, 0];
    was = [x, y, clock];
    set({ x, y, z, dx: clamp(dx, -8, 8), dy: clamp(dy, -8, 8), there: moment.helper, looks, lost, t }, clock);
    asks.forEach(([one, right, up], i) => {
      size(one, during(t, T.guess + 0.9 + i * 0.35, T.title - 0.1, 0.4) * moment.told);
      one.position.set(x + right, y + up + Math.sin(clock * 1.2 + i * 2) * 0.08, z);
    });
  };
}

/** What foottrace prints where the record ends. It stands before the first track of the night. */
export function edge(to: Object3D, { mark }: Tale): Act {
  const { x, z } = NIGHT[0]!;
  const one = board(to, mark.split(' — ').map((text) => ({ text, small: true, color: '#ffc247' })), [x - 5.2, high(x - 5.2, z) + 0.05, z + 0.4], { high: 0.62, dark: true });
  one.rotation.x = -0.3;
  return ({ when, edge: much, told }) => size(one, much * (1 - told) * ease.inOut(win(1, 0.55, Math.abs(when - 5))));
}
