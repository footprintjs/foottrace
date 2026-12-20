import { legacyChannels } from '../../evidence/recordCapture/legacy.js';
import type { LogAddress } from '../../memory/eventPosition.js';
import { field, list, sameAddress, snapshotAddress, type Budget } from './read.js';

function bound(raw: unknown, address: LogAddress, length: number, budget: Budget): boolean {
  const rawAddress = field(raw, 'logAddress');
  const commits = field(raw, 'commits');
  return (
    field(raw, 'runId') === address.logRunId &&
    rawAddress !== undefined &&
    sameAddress(snapshotAddress(rawAddress, budget), address) &&
    field(commits, 'from') === 0 &&
    field(commits, 'to') === length
  );
}

export function rootCapture(raw: unknown, address: LogAddress, length: number, budget: Budget) {
  if (address.drillPath.length !== 0) return undefined;
  const note = field(raw, 'capture');
  const version = field(note, 'version');
  if (
    (version !== 1 && version !== 2) ||
    field(note, 'scope') !== 'root-log' ||
    field(raw, 'runId') !== address.logRunId ||
    field(note, 'persistence') !== 'memory-only' ||
    !bound(note, address, length, budget)
  )
    return undefined;
  const channels = legacyChannels(note, version);
  return channels && { channels, completed: field(field(note, 'boundary'), 'status') === 'completed' };
}

/** Sharing applies to the entire exported tree, even when only a child calculated a value. */
export function withheldExport(raw: unknown, budget: Budget): boolean {
  const sources = field(raw, 'readSources');
  const marked = (packet: unknown, marker: string) => {
    const flags = field(packet, 'limitations');
    return flags !== undefined && list(flags, budget, 64).includes(marker);
  };
  try {
    return (
      marked(field(raw, 'capture'), 'redacted-export') ||
      marked(sources, 'redacted-source-export') ||
      marked(field(sources, 'ownership'), 'redacted-export')
    );
  } catch {
    return true;
  }
}

/** Native computation evidence also needs the enclosing observation's permissions.
 * Direct host-authorized scopes have no engine envelope and are validated separately. */
export function computationBoundary(
  raw: unknown,
  address: LogAddress,
  log: readonly unknown[],
  budget: Budget,
  resumed: boolean,
): boolean {
  const capture = field(raw, 'capture');
  const sourceMode = field(field(capture, 'channels'), 'readSources');
  if (sourceMode === 'disabled' || sourceMode === 'failed') return false;
  const modes = field(capture, 'modes');
  if (modes !== undefined) {
    if (field(modes, 'writeProvenance') !== 'reads-prefix') return false;
    if (
      field(modes, 'readTracking') !== 'full' &&
      log.some((item) => {
        return ['trace', 'unchangedSets'].some((channel) => {
          const rows = field(item, channel);
          return (
            Array.isArray(rows) &&
            rows.some((row) => {
              const proof = field(row, 'derivation');
              return (
                field(field(proof, 'left'), 'value') !== undefined ||
                field(field(proof, 'right'), 'value') !== undefined
              );
            })
          );
        });
      })
    )
      return false;
  }
  if (resumed) return true; // Each leg must pass its own stricter, contiguous-cut checks.
  if (field(raw, 'runId') !== address.logRunId) return false;
  const sources = field(raw, 'readSources');
  if (sources === undefined) return true; // A local rule can exist without any occurrence handles.
  const owner = field(sources, 'ownership');
  const limitations = list(field(sources, 'limitations'), budget, 16);
  if (
    limitations.some(
      (x) => x !== 'untracked-read' && x !== 'sink-source-unsupported' && x !== 'source-history-not-included',
    )
  )
    return false;
  if (list(field(owner, 'limitations'), budget, 16).length) return false;
  const first = new Map<string, number>();
  log.forEach((item, index) => {
    const id = field(item, 'runtimeStageId');
    if (typeof id === 'string' && !first.has(id)) first.set(id, index);
  });
  return list(field(owner, 'executions'), budget, log.length).every((entry) => {
    const id = field(entry, 'runtimeStageId');
    return typeof id === 'string' && first.has(id) && field(entry, 'firstCommit') === first.get(id);
  });
}

export function rootSources(raw: unknown, address: LogAddress, length: number, budget: Budget) {
  if (address.drillPath.length !== 0) return undefined;
  const sources = field(raw, 'readSources');
  const owner = field(sources, 'ownership'),
    record = field(sources, 'record');
  const executions = field(owner, 'executions'),
    status = field(sources, 'status');
  if (
    field(sources, 'version') !== 2 ||
    field(owner, 'version') !== 1 ||
    field(sources, 'persistence') !== 'memory-only' ||
    (status !== 'captured' && status !== 'partial') ||
    field(sources, 'runId') !== address.logRunId ||
    !bound(owner, address, length, budget) ||
    field(field(sources, 'commits'), 'from') !== 0 ||
    field(field(sources, 'commits'), 'to') !== length ||
    field(owner, 'status') !== 'captured' ||
    field(owner, 'segment') !== 1 ||
    field(record, 'segment') !== 1 ||
    !Array.isArray(executions) ||
    !sameAddress(snapshotAddress(field(record, 'address'), budget), address)
  )
    return undefined;
  return { record, executions };
}
