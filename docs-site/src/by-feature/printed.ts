/** For the samples: the saved night as they use it, and a `console` that keeps what it is given, in the form that Node prints. */
import { format } from 'node:util';
import { night as saved } from '../snow/answers.ts';

export const night = { ...saved.record, reads: saved.reads, controlDeps: saved.controlDeps! };

export function paper() {
  const lines: string[] = [];
  return { lines, console: { log: (...what: unknown[]) => void lines.push(...format(...what).split('\n')) } };
}
