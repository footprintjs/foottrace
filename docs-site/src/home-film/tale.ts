/** What the film shows of the two records. It is worked out while the site is built, and goes to the browser as plain values. */
import { after, evening } from '../snow/answers.ts';
import { EVENING, MARK, NIGHT, NOT_TAKEN, lit, who } from '../snow/story.ts';
import { BACK } from './script.ts';

/** What stands at each track in the picture. */
export interface Track { readonly name: string; readonly says?: string; readonly by?: string }
export interface Tale {
  readonly night: readonly Track[];
  readonly evening: readonly Track[];
  readonly notTaken: string;
  /** What foottrace prints where the record ends. */
  readonly mark: string;
  /** The towns that the app shows after each step. */
  readonly towns: readonly (readonly (readonly [name: string, town: string])[])[];
}
export const tale = (): Tale => ({
  night: NIGHT.map(({ name, says }) => ({ name, ...(says && { says }) })),
  evening: EVENING.map(({ id, name, says }) => ({ name, by: who(id), ...(says && { says }) })),
  notTaken: NOT_TAKEN,
  mark: MARK,
  towns: EVENING.map((_, n) => ['Leo', 'Mia', 'Zoe'].map((name) => [name, String(after(evening, n)[`town.${name}`])] as const)),
});

/** If the records say that other tracks are on the way back, the build stops. */
export function agrees(): void {
  const on = (all: readonly { id: string }[]) => all.flatMap((track, i) => (lit(track as (typeof NIGHT)[number]) ? [i] : [])).reverse().join();
  if (on(NIGHT) !== BACK.night.join() || on(EVENING) !== BACK.evening.join()) throw new Error('The film no longer follows the way back of the records.');
}
