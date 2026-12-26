/** What the pictures show of the two records. */
import { after, evening } from './answers.ts';
import { BACK } from './script.ts';
import { EVENING, MARK, NIGHT, NOT_TAKEN, lit, who } from './story.ts';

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

/** Do the pictures light the tracks that the records name on the way back? A test asks this. */
export function agrees(): void {
  const on = (all: readonly { id: string }[]) => all.flatMap((track, i) => (lit(track as (typeof NIGHT)[number]) ? [i] : [])).reverse().join();
  if (on(NIGHT) !== BACK.night.join() || on(EVENING) !== BACK.evening.join()) throw new Error('The pictures no longer light the way back of the records.');
}
