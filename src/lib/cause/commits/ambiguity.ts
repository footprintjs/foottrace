import { RecordRefusal } from '../recordValidation.js';
import type { CommitPosition, WriterRequest } from './types.js';

// Direct callers must never receive an ambiguous position as a writer. The graph can
// independently check its header, but only for this exact, already-authorized request.
const positions = new WeakMap<object, { query: WriterRequest; position: CommitPosition }>();

export function uncertain(query: WriterRequest, position: CommitPosition): never {
  const error = new RecordRefusal('ambiguous');
  positions.set(error, { query, position });
  throw error;
}

export function uncertainPosition(error: unknown, query: WriterRequest) {
  const seen = error && typeof error === 'object' ? positions.get(error) : undefined;
  if (seen?.query !== query) throw error;
  return seen.position;
}
