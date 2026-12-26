import { defineCollection } from 'astro:content';
import { docsLoader, i18nLoader } from '@astrojs/starlight/loaders';
import { docsSchema, i18nSchema } from '@astrojs/starlight/schema';
import { withReference } from 'footprint-docs/starlight';
import { reference } from './reference.ts';

export const collections = {
  docs: defineCollection({ loader: withReference(docsLoader(), reference), schema: docsSchema() }),
  i18n: defineCollection({ loader: i18nLoader(), schema: i18nSchema() }),
};
