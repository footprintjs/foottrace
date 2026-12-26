/** The features as items of the menu. The mark of each one has the colour of its page (../watch/frame.css). */
import { FEATURES, groundOf, type Group } from './list.ts';

export const featuresIn = (group: Group) =>
  FEATURES.filter((one) => one.group === group).map((one) => ({
    label: one.name, link: `/features/${one.slug}/`, attrs: { style: `--of:${groundOf(one)}` },
  }));
