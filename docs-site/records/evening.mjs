// The evening: an address list on a screen. There is no flow to run. The app, a person and an AI agent act on it, one after the other.
import { defineJourneyMap } from 'hcifootprint';

const START = { open: false, 'town.Ben': 'North', 'town.Ada': 'South', 'town.Leo': '', 'town.Mia': 'South', 'town.Zoe': 'South', sent: false };
/** The year in which somebody confirmed each town. These years are in the code and not in the state of the app, so no record has them. */
const CONFIRMED = { Ben: 2026, Ada: 2025, Leo: 2026, Mia: 2023, Zoe: 2022 };
const OLD = Object.keys(CONFIRMED).filter((name) => CONFIRMED[name] < 2024).map((name) => `town.${name}`);

// #region actions
const map = defineJourneyMap('address-list', {
  pages: {
    list: {
      route: '/list',
      actions: {
        'open-list': { does: 'Open the address list', writes: ['open'] },
        'set-leo': { does: 'Write the town of Leo', writes: ['town.Leo'], when: { open: { eq: true } } },
        'remove-old': { does: 'Remove every town that nobody confirmed for two years', writes: OLD, when: { open: { eq: true } } },
        'send-list': { does: 'Give the list to the night run', writes: ['sent'], when: { open: { eq: true } } },
      },
    },
  },
});
// #endregion

/** The app when it has just started. */
export async function app() {
  const session = map.createSession({ node: 'list', state: START });
  session.registerActions('list', {
    handlers: {
      'open-list': () => session.updateState({ open: true }),
      'set-leo': ({ town }) => session.updateState({ 'town.Leo': town }),
      'remove-old': () => session.updateState(Object.fromEntries(OLD.map((key) => [key, '']))),
      'send-list': () => session.updateState({ sent: true }),
    },
  });
  await new Promise((done) => setTimeout(done)); // the page is ready: the app itself makes the first commit
  return session;
}

/** Somebody acts. It says whether the app allowed it. */
export async function act(session, action, source, payload) {
  const fired = session.fire(`list.${action}`, { source, payload });
  if (fired.ok) await fired.whenSettled;
  return fired.ok;
}

/** What happens in the evening, and who does it. The AI agent is a call with the source `agent`: no model runs here. */
export const EVENING = [['open-list', 'user'], ['set-leo', 'user', { town: 'East' }], ['remove-old', 'agent'], ['send-list', 'user']];
