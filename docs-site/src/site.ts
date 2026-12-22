/** Who makes this library, and what it belongs to. The header, the footer and the data for search engines read it here. */
export const AUTHOR = {
  name: 'Sanjay Krishna Anbalagan',
  site: 'https://sanjay1909.github.io/',
  linkedin: 'https://www.linkedin.com/in/sanjay-krishna-anbalagan/',
  github: 'https://github.com/sanjay1909',
} as const;

export const ECOSYSTEM = 'https://footprintjs.github.io/';
export const ORGANIZATION = 'https://github.com/footprintjs';

/** The libraries of the ecosystem that a reader of this site may need next. */
export const FAMILY = [
  ['footprintjs', 'https://footprintjs.github.io/footPrint/', 'Build a program as a flow, and every run is recorded.'],
  ['foottrace', 'https://footprintjs.github.io/foottrace/', 'The record itself, and the tools to read it.'],
  ['agentfootprint', 'https://agentfootprint.dev/', 'Build AI agents whose steps you can trace.'],
  ['HACI Footprint', 'https://footprintjs.github.io/hcifootprint/', 'Apps that people and AI agents use together.'],
  ['VizFootprint', 'https://footprintjs.github.io/vizfootprint/', 'Charts that keep the way to each finding.'],
  ['Flow Lens', 'https://footprintjs.github.io/explainable-ui/', 'See a recorded flow on the screen.'],
] as const;

export const NAME = 'foottrace';
export const SITE = 'https://footprintjs.github.io/foottrace/';
export const REPOSITORY = 'https://github.com/footprintjs/foottrace';
export const NPM = 'https://www.npmjs.com/package/foottrace';
/** The main pages, in the order of the header. */
export const PAGES = [
  ['How it works', '/foottrace/how-it-works/'],
  ['Features', '/foottrace/features/'],
  ['Docs', '/foottrace/getting-started/quick-start/'],
  ['Ecosystem', ECOSYSTEM],
] as const;
