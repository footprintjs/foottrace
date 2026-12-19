import { beginLocatedRead, endLocatedRead, takeLocation, type LocatedRead } from '../readLocation.js';
import type { ReadSourceOwner } from '../../read-sources/types.js';
import { readSource, type SourceReadPort } from './sourceRead.js';
import { trackedRead, type TrackedReadPort } from './trackedRead.js';

/** One native traversal with an observation closed even if a read or privacy callback throws. */
export function locatedRead(
  port: SourceReadPort & TrackedReadPort,
  path: string[],
  key: string | undefined,
  withSource: boolean,
  owner: ReadSourceOwner | undefined,
  privacy: 'visible' | 'redacted' | (() => 'visible' | 'redacted'),
): LocatedRead {
  const observation = beginLocatedRead();
  try {
    const result = withSource
      ? readSource(port, path, key as string, owner as ReadSourceOwner, privacy, observation)
      : { value: trackedRead(port, key, observation), occurrence: undefined, visible: true };
    const location = takeLocation(observation, key, result.value, result.visible);
    return Object.freeze({
      value: result.value,
      occurrence: result.occurrence,
      ...(location === undefined ? {} : { location }),
    });
  } finally {
    endLocatedRead(observation);
  }
}
