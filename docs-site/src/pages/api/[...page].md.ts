/** The page of each name as plain text, for an AI or any other reader without a browser. */
import { textPages } from 'footprint-docs/starlight';
import { reference } from '../../reference.ts';

export const { getStaticPaths, GET } = textPages(reference);
