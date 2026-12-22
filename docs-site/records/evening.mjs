// The evening: an address list on a screen. There is no flow to run. The app, a person and an AI agent act on it, one after the other.
import { defineJourneyMap } from 'hcifootprint';

/** The app's own state, and the year in which somebody confirmed each town. */
export const start = { open: false, 'town.Ben': 'North', 'town.Ada': 'South', 'town.Leo': '', 'town.Mia': 'South', 'town.Zoe': 'South', sent: false };
const towns = ['town.Ben', 'town.Ada', 'town.Leo', 'town.Mia', 'town.Zoe'];
const confirmed = { Ben: 2026, Ada: 2025, Leo: 2026, Mia: 2023, Zoe: 2022 };

// #region actions
const map = defineJourneyMap('address-list', {
  pages: {
    list: {
      route: '/list',
      actions: {
        'open-list': { does: 'Open the address list', writes: ['open'] },
        'set-town': { does: 'Write the town of one person', writes: towns, when: { open: { eq: true } } },
        'remove-old': { does: 'Remove every town that nobody confirmed for two years', writes: towns, when: { open: { eq: true } } },
        'send-list': { does: 'Give the list to the night run', writes: ['sent'], when: { open: { eq: true } } },
      },
    },
  },
});
// #endregion

export async function evening() {
  const session = map.createSession({ node: 'list', initialState: start });
  session.registerActions('list', {
    handlers: {
      'open-list': () => session.updateState({ open: true }),
      'set-town': ({ name, town }) => session.updateState({ [`town.${name}`]: town }),
      'remove-old': () => session.updateState(Object.fromEntries(Object.keys(confirmed).filter((name) => confirmed[name] < 2024).map((name) => [`town.${name}`, '']))),
      'send-list': () => session.updateState({ sent: true }),
    },
  });
  await new Promise((done) => setTimeout(done)); // the page is ready: the app itself makes the first commit
  for (const [id, source, payload] of [['open-list', 'user'], ['set-town', 'user', { name: 'Leo', town: 'East' }], ['remove-old', 'agent'], ['send-list', 'user']]) {
    const fired = session.fire(`list.${id}`, { source, payload });
    if (!fired.ok) throw new Error(`${id} was refused: ${JSON.stringify(fired)}`);
    await fired.whenSettled;
  }
  return session;
}
