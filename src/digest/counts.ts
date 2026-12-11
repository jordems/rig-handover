import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseLine } from './read.js';
import type { RunLine, RunStatus } from './types.js';

export type StatusCounts = Record<RunStatus, number>;

// Run lines by status. Rows are per job and lose the per-status line counts, so count lines.
export function countStatuses(lines: RunLine[]): StatusCounts {
  const counts: StatusCounts = { ok: 0, retry: 0, fail: 0 };
  for (const l of lines) counts[l.status] += 1;
  return counts;
}

// Counts over the parsed lines of runs/<night>.jsonl; bad lines are not counted.
export function readCounts(runsDir: string, night: string): StatusCounts {
  let text = '';
  try {
    text = readFileSync(join(runsDir, `${night}.jsonl`), 'utf8');
  } catch {
    // unreadable night: zero counts
  }
  const lines: RunLine[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim() === '' ? null : parseLine(raw);
    if (line) lines.push(line);
  }
  return countStatuses(lines);
}
