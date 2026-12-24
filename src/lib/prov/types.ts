import type { PreparedReadSources } from '../cause/recordSources.js';
import type { Attention } from '../cause/types.js';
import type { GapCode } from '../evidence/codes.js';
import type { ControlDependency } from '../memory/backtrack.js';
import type { LogAddress } from '../memory/eventPosition.js';
import type { CommitBundle, TraceEntry } from '../memory/types.js';

export interface ProvExportOptions {
  /** The beginning of each address in the graph: an `https:` address of yours, or a `urn:`. */
  readonly base: string;
  /** `'none'` is the only choice so far: the graph never has the values. */
  readonly values?: 'none';
  /** How many entries it takes, at most. Without it, 4,096. */
  readonly maxCommits?: number;
  /** How many writes it takes, at most. Without it, 16,384. */
  readonly maxRows?: number;
  /** How many names of reads it takes, at most. Without it, 16,384. */
  readonly maxReads?: number;
  /** How many fields it looks at, at most. Without it, 50,000. */
  readonly maxFields?: number;
  /** How many things the graph has, at most. Without it, 32,768. */
  readonly maxNodes?: number;
  /** How many links the graph has, at most. Without it, 32,768. */
  readonly maxRelations?: number;
  /** How many bytes of names it takes, at most. Without it, 1,048,576. */
  readonly maxStringBytes?: number;
  /** How many bytes the graph has as text, at most. Without it, 1,048,576. */
  readonly maxOutputBytes?: number;
  /** How deep the data may be nested. Without it, 128. */
  readonly maxDepth?: number;
  /** How many small steps of work it may take. Without it, 250,000. */
  readonly maxWork?: number;
}
export type ProvLimits = Required<ProvExportOptions>;
export type ProvValue = string | number | boolean | null | ProvNode | readonly ProvValue[];
export interface ProvNode {
  readonly [key: string]: ProvValue;
}
export interface ProvExportGap {
  readonly code: GapCode;
  readonly commitIdx?: number;
  readonly rowIdx?: number;
  readonly reason?: string;
  /** Processed routine observations, or withheld reports; never an inferred total for an uninspected tail. */
  readonly count?: number;
}
export interface ProvDocument {
  readonly '@context': ProvNode;
  readonly '@graph': readonly ProvNode[];
}
export interface ProvExport {
  readonly document: ProvDocument;
  readonly gaps: readonly ProvExportGap[];
  readonly complete: boolean;
}
export interface AdmittedRow extends TraceEntry {
  readonly commitIdx: number;
  readonly rowIdx: number;
}
export interface AdmittedCommit {
  readonly commitIdx: number;
  readonly bundle: CommitBundle;
  readonly rows: readonly AdmittedRow[];
}
export interface ProvPrivacy {
  readonly hideAllPaths: boolean;
  readonly redactedPaths: readonly string[];
  hides(path: string): boolean;
}
export interface AdmittedProvRecord {
  readonly commits: readonly AdmittedCommit[];
  readonly log: CommitBundle[];
  readonly reads?: Map<string, string[]>;
  readonly control?: Map<string, ControlDependency>;
  readonly attention?: Map<string, readonly Attention[]>;
  readonly address?: LogAddress;
  readonly privacy: ProvPrivacy;
  readonly readSources?: PreparedReadSources;
  readonly gaps: readonly ProvExportGap[];
  readonly complete: false;
}
