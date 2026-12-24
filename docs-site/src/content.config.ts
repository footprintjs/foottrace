import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { withReference } from 'footprint-docs/starlight';
import { reference } from './reference.ts';

export const collections = { docs: defineCollection({ loader: withReference(docsLoader(), reference), schema: docsSchema() }) };
