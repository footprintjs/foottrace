/** The features as items of the menu, each with a dot in the colour of its page. */
import { dot } from 'footprint-docs/starlight/menu';
import { FEATURES, groundOf, type Group } from './list.ts';

export const featuresIn = (group: Group) =>
  FEATURES.filter((one) => one.group === group).map((one) => ({
    label: one.name, link: `/features/${one.slug}/`, attrs: { style: dot(`color-mix(in oklab,${groundOf(one)} 60%,#fff)`, groundOf(one)) },
  }));
