/** What each picture shows, for readers who cannot see it. */
import type list from './shots.json';
export type Name = keyof (typeof list)['shots'];
export const seen: Readonly<Record<Name, string>> = {
  one: 'One footprint in the snow, seen from near.',
  marked: 'A row of poles with the names of the steps, and footprints from one to the next. The pole “Sled of that town” has none. At the end stands the sled to the North with Mia’s parcel.',
  open: 'An app in an open field of snow: a list with the towns of Leo, Mia and Zoe. The footprints before it follow no marked way. Each one says who acted: the app, a person or an AI agent.',
  why: 'Four footprints. A light goes from the newest one back to the oldest, and at each one a card says what the record holds.',
  moment: 'Five footprints. One after the other gets a light, and a sign with the name of its step.',
  forward: 'A light goes from the footprint where the sled was chosen to the next one, where the parcel was loaded.',
  ends: 'The light comes to the first footprint. Beyond it there is no track, but a sign: also consumed args, slice may be incomplete here.',
  dies: 'Three footprints of five. The fourth pole has fallen, and a sign beside it says SIGKILL. The three footprints still give light.',
  secret: 'A sign with a phone number stands for the program. The card at the footprint says REDACTED.',
  plain: 'A footprint, and beside it a sheet of paper with a part of the same step as JSON.',
};
/** The same two pictures once their tracks are lit: the way back to an answer. */
export const lit: Readonly<Partial<Record<Name, string>>> = {
  marked: 'The row of poles again. The four footprints that led to the North are lit, and at each one a card says what the record holds.',
  open: 'The open field again. Two footprints are lit: an AI agent had emptied Mia’s town, and a person had opened the list before.',
};
