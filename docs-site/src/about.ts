/** What a search engine and a link preview get to know about this site. */
import { FIRST, WORDS } from './clock/script.ts';
import { AUTHOR, ECOSYSTEM, NAME, NPM, ORGANIZATION, REPOSITORY, SITE } from './site.ts';

const person = `${AUTHOR.site}#person`; // the same person as on the author's own website
const data = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', '@id': `${SITE}#website`, name: NAME, url: SITE, inLanguage: 'en', publisher: { '@id': `${ECOSYSTEM}#org` }, author: { '@id': person } },
    {
      '@type': 'SoftwareSourceCode', '@id': `${SITE}#software`, name: NAME, url: SITE, codeRepository: REPOSITORY, sameAs: NPM,
      programmingLanguage: 'TypeScript', license: 'https://opensource.org/license/mit', author: { '@id': person }, creator: { '@id': person },
    },
    { '@type': 'Organization', '@id': `${ECOSYSTEM}#org`, name: 'footprintjs', url: ECOSYSTEM, sameAs: [ORGANIZATION], founder: { '@id': person } },
    { '@type': 'Person', '@id': person, name: AUTHOR.name, url: AUTHOR.site, sameAs: [AUTHOR.linkedin, AUTHOR.github] },
  ],
};
const card = { 'og:image': `${SITE}card.jpg`, 'og:image:width': '1200', 'og:image:height': '630', 'og:image:alt': `${WORDS[0].title} ${FIRST}` };

export const head = [
  { tag: 'meta' as const, attrs: { name: 'author', content: AUTHOR.name } },
  ...Object.entries(card).map(([property, content]) => ({ tag: 'meta' as const, attrs: { property, content } })),
  { tag: 'meta' as const, attrs: { name: 'twitter:card', content: 'summary_large_image' } },
  { tag: 'link' as const, attrs: { rel: 'author', href: AUTHOR.site } },
  { tag: 'script' as const, attrs: { type: 'application/ld+json' }, content: JSON.stringify(data) },
];

/** For the head of a page that is night in both themes. The browser knows it before it draws, and the style reads it: styles/custom.css. */
export const night = [{ tag: 'meta' as const, attrs: { name: 'color-scheme', content: 'dark' } }];
/** For the head of a page that asks "why did this happen?": it is black and white. What that means is in detective/noir.css. */
export const noir = [...night, { tag: 'meta' as const, attrs: { name: 'look', content: 'noir' } }];
