import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import repoDocs, { GUIDES } from './scripts/repo-docs.mjs';
import stackedTables from './scripts/stacked-tables.mjs';
import { head } from './src/about.ts';
import { AUTHOR, NPM, REPOSITORY } from './src/site.ts';

const source = (file) => new URL(`../src/${file}.ts`, import.meta.url).pathname;

export default defineConfig({
  site: 'https://footprintjs.github.io',
  base: '/foottrace',
  vite: {
    environments: { client: { build: { minify: 'terser', rolldownOptions: { output: { minify: true } } } } },
    // The site shows this repository's foottrace, not a published copy.
    resolve: {
      alias: [
        { find: /^foottrace$/, replacement: source('index') },
        { find: /^foottrace\/([a-z-]+)$/, replacement: source('$1') },
      ],
    },
    server: { fs: { allow: ['..'] } },
  },
  integrations: [
    repoDocs(),
    stackedTables(),
    starlight({
      title: 'foottrace',
      description: 'A record of each step of a run, and the tools to read it: go back to any moment, and ask why.',
      social: [
        { icon: 'github', label: 'GitHub', href: REPOSITORY },
        { icon: 'npm', label: 'npm', href: NPM },
        { icon: 'linkedin', label: `${AUTHOR.name} on LinkedIn`, href: AUTHOR.linkedin },
      ],
      components: { SiteTitle: './src/components/HeaderLinks.astro', Banner: './src/components/SmallNav.astro', Footer: './src/components/Footer.astro' },
      customCss: ['./src/styles/custom.css'],
      head,
      sidebar: [
        { label: 'How it works', link: '/how-it-works/' },
        { label: 'Features', link: '/features/' },
        { label: 'Start', items: [{ label: 'Quick start', slug: 'getting-started/quick-start' }] },
        { label: 'Guides', items: GUIDES.map(([slug]) => ({ slug: `guides/${slug}` })) },
      ],
    }),
  ],
});
