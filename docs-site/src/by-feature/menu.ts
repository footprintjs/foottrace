/** The features as items of the menu. Those that ask why have a green mark (../parts/frame.css). */
import { FEATURES, type Group } from './list.ts';

export const featuresIn = (group: Group) =>
  FEATURES.filter((one) => one.group === group).map((one) => ({
    label: one.name, link: `/features/${one.slug}/`, attrs: one.why ? { 'data-why': '' } : {},
  }));
