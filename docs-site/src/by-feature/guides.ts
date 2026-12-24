/** The menu has the features and not their guides. On the page of a guide, its feature is the marked item, and the way back to it. */
import { guidesOf } from 'footprint-docs/starlight/menu';
import { FEATURES, hrefOf } from './list.ts';

export const HOMES = FEATURES.map((one) => ({ href: hrefOf(one), guides: one.deeper.map(([, path]) => path) }));
export const onRequest = guidesOf(HOMES);
