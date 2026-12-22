/**
 * The guides of the site are files of the library itself: the ones in GUIDES, out of docs/ and the READMEs in src/lib.
 * Before a build, each one is copied to src/content/docs/guides with a title, and its links are pointed at the site.
 * The copies are not in git. Change the file in the library, not the copy.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TO = fileURLToPath(new URL('../src/content/docs/guides/', import.meta.url));
const GITHUB = 'https://github.com/footprintjs/foottrace/blob/main/';

/** The page, its title, and the file it comes from. The sidebar has the same order. */
export const GUIDES = [
  ['record-contract', 'The record contract', 'docs/guides/record-contract.md', 'What a record is, and how to write one from any program.'],
  ['time-travel', 'Time travel', 'src/lib/time-travel/README.md', 'A cursor over a finished run, with the state at every stop.'],
  ['walk-back', 'Walk back and forward', 'src/lib/slice/README.md', 'Why a value is what it is, and what it fed.'],
  ['cause', 'Cause and impact', 'docs/cause.md', 'Bounded questions about causes, with evidence, alternatives and gaps.'],
  ['run-evidence', 'Run evidence', 'src/lib/run-evidence/README.md', 'Why a stage ran, what a decider weighed, and why it stopped.'],
  ['observations', 'Host observations', 'src/lib/observations/README.md', 'What a gateway or a queue saw, kept beside the run.'],
  ['evidence', 'Evidence requirements', 'src/lib/evidence/README.md', 'Which claims a check supports, and which stay open.'],
  ['read-sources', 'Read sources', 'docs/read-sources.md', 'Which commit a read took its value from.'],
  ['read-locations', 'Read locations', 'docs/read-locations.md', 'Where a read looked, and what was not there.'],
  ['metadata', 'Trace metadata', 'docs/metadata.md', 'Questions about a record without its values.'],
  ['values', 'Record values', 'docs/record-values.md', 'Each repeated value stored once, by its content.'],
  ['prov', 'PROV-O export', 'docs/prov.md', 'A record as JSON-LD, in the W3C standard for provenance.'],
  ['ids', 'IDs', 'src/lib/ids/README.md', 'The address of a stage, of a try, and of a call.'],
];

const pageOf = new Map(GUIDES.map(([slug, , file]) => [file, slug]));

/** Where a link of `file` goes on the site: to the page of that file, or else to the file on GitHub. */
export function linkFrom(file, link, base) {
  if (link.startsWith('#')) return link;
  const own = link.startsWith(GITHUB) ? link.slice(GITHUB.length) : link;
  if (/^[a-z][a-z+.-]*:/i.test(own)) return link;
  const [path, anchor] = own.split('#');
  const target = own === link ? posix.normalize(posix.join(posix.dirname(file), path)) : path;
  const slug = pageOf.get(target) ?? pageOf.get(posix.join(target, 'README.md'));
  return `${slug ? `${base}/guides/${slug}/` : GITHUB + target.replace(/\/$/, '')}${anchor ? `#${anchor}` : ''}`;
}

/** The body of a guide: without its first heading, because the page has the title, and with links that work on the site. */
export function guide(file, text, base) {
  let code = false;
  let titled = false;
  return text.split('\n').flatMap((line) => {
    if (/^\s*(```|~~~)/.test(line)) code = !code;
    if (code) return [line];
    if (!titled && line.startsWith('# ')) {
      titled = true;
      return [];
    }
    return [line.replace(/(\]\()([^)\s]+)(\)| ")/g, (_, open, link, close) => `${open}${linkFrom(file, link, base)}${close}`)];
  }).join('\n');
}

export default function repoDocs() {
  return {
    name: 'repo-docs',
    hooks: {
      'astro:config:setup': ({ config, addWatchFile }) => {
        rmSync(TO, { recursive: true, force: true });
        mkdirSync(TO, { recursive: true });
        for (const [slug, title, file, description] of GUIDES) {
          const head = { title, description, editUrl: `https://github.com/footprintjs/foottrace/edit/main/${file}` };
          const top = Object.entries(head).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n');
          writeFileSync(`${TO}${slug}.md`, `---\n${top}\n---\n${guide(file, readFileSync(ROOT + file, 'utf8'), config.base.replace(/\/$/, ''))}`);
          addWatchFile(ROOT + file);
        }
      },
    },
  };
}
