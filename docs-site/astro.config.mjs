import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import repoDocs, { GUIDES } from './scripts/repo-docs.mjs';
import stackedTables from './scripts/stacked-tables.mjs';
import { referencePages } from 'footprint-docs/starlight';
import { featuresIn } from './src/by-feature/menu.ts';
import { DOORS, reference } from './src/reference.ts';
import { head } from './src/about.ts';
import { AUTHOR, NPM, REPOSITORY } from './src/site.ts';

const source = (file) => new URL(`../src/${file}.ts`, import.meta.url).pathname;

export default defineConfig({
  site: 'https://footprintjs.github.io',
  base: '/foottrace',
  vite: {
    environments: { client: { build: { minify: 'terser', rolldownOptions: { output: { minify: true } } } } },
    // Not lightningcss: it writes `animation-timeline` into `animation`. No browser reads that, and what moves with the page stands still (checks/built.mjs).
    build: { cssMinify: 'esbuild' },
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
    referencePages({ reference }),
    starlight({
      title: 'foottrace',
      description: 'A record of each step of a run, and the tools to read it: go back to any moment, and ask why.',
      social: [
        { icon: 'github', label: 'GitHub', href: REPOSITORY },
        { icon: 'npm', label: 'npm', href: NPM },
        { icon: 'linkedin', label: `${AUTHOR.name} on LinkedIn`, href: AUTHOR.linkedin },
      ],
      components: { SiteTitle: './src/components/HeaderLinks.astro', Banner: './src/components/SmallNav.astro', Footer: './src/components/Footer.astro' },
      customCss: ['./src/styles/custom.css', './src/parts/parts.css', './src/parts/frame.css', './src/parts/reading.css', './src/detective/noir.css'],
      head,
      routeMiddleware: ['footprint-docs/starlight/menu', './src/by-feature/guides.ts'],
      pagefind: { ranking: { pageLength: 0.3, metaWeights: { title: 0 } } },
      sidebar: [
        { label: 'Start', items: [{ label: 'Quick start', slug: 'getting-started/quick-start' }, { label: 'How it works', link: '/how-it-works/' }, { label: 'All features', link: '/features/' }] },
        ...['Ask a record', 'Write a record', 'Hand it on'].map((group) => ({ label: group, items: featuresIn(group) })),
        { label: 'All names', collapsed: true, items: [{ label: 'A to Z', slug: 'api' }, ...DOORS.map(({ door }) => ({ label: door, slug: `api/${door}` }))] },
      ],
    }),
  ],
});
