import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';

const NORMAL = '2026-01-01';
const EMPTY = '2026-01-02';
const BAD = '2026-01-03';
const MISSING = '2026-01-04';

const l = (at: string, job: string, status: string, owner: string | null, error?: string) =>
  JSON.stringify({ at, job, status, owner, ...(error ? { error } : {}) });

type Body = {
  night: string;
  badLines: number;
  rows: { job: string; owner: string | null; retries: number; lastStatus: string }[];
};

let dir: string;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'rig-digest-'));
  const normal = [
    l('2026-01-01T01:00:00Z', 'zeta', 'ok', 'ana'),
    l('2026-01-01T01:10:00Z', 'alpha', 'retry', 'bo'),
    l('2026-01-01T01:11:00Z', 'alpha', 'retry', 'bo'),
    l('2026-01-01T01:12:00Z', 'alpha', 'retry', 'bo'),
    l('2026-01-01T01:13:00Z', 'alpha', 'ok', 'bo'),
    l('2026-01-01T02:00:00Z', 'mid', 'fail', 'cy', 'boom'),
    l('2026-01-01T03:00:00Z', 'noowner', 'ok', null),
  ];
  writeFileSync(join(dir, `${NORMAL}.jsonl`), normal.join('\n') + '\n');
  writeFileSync(join(dir, `${EMPTY}.jsonl`), '');
  writeFileSync(
    join(dir, `${BAD}.jsonl`),
    [l('2026-01-03T01:00:00Z', 'b', 'ok', 'ana'), 'not json {', l('2026-01-03T02:00:00Z', 'a', 'ok', 'bo')].join('\n') +
      '\n',
  );
  app = createApp({ adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60, runsDir: dir });
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

const order = ['alpha', 'mid', 'noowner', 'zeta'];

describe('normal night', () => {
  it('page: 200, sorted jobs, dash for null owner, warn rows', async () => {
    const res = await app.request(`/digest/${NORMAL}`);
    const html = await res.text();
    expect(res.status).toBe(200);
    const pos = order.map((j) => html.indexOf(`<td>${j}</td>`));
    expect(pos.every((p) => p >= 0)).toBe(true);
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    const rows = html.split('<tr').filter((r) => r.includes('<td>'));
    const row = (j: string) => rows.find((r) => r.includes(`<td>${j}</td>`))!;
    expect(row('alpha')).toContain('class="warn"');
    expect(row('mid')).toContain('class="warn"');
    expect(row('zeta')).not.toContain('class="warn"');
    expect(row('noowner')).not.toContain('class="warn"');
    expect(row('noowner')).toContain('<td>—</td>');
  });

  it('json: 200, rows in the same order as the page', async () => {
    const res = await app.request(`/api/digest/${NORMAL}`);
    const body = (await res.json()) as Body;
    expect(res.status).toBe(200);
    expect(body.night).toBe(NORMAL);
    expect(body.badLines).toBe(0);
    expect(body.rows.map((r) => r.job)).toEqual(order);
    expect(body.rows.find((r) => r.job === 'alpha')?.retries).toBe(3);
    expect(body.rows.find((r) => r.job === 'mid')?.lastStatus).toBe('fail');
    expect(body.rows.find((r) => r.job === 'noowner')?.owner).toBeNull();
  });
});

describe('missing night', () => {
  it('page: 404', async () => {
    const res = await app.request(`/digest/${MISSING}`);
    expect(res.status).toBe(404);
    expect(await res.text()).toContain(`no run log for ${MISSING}`);
  });

  it('json: 404', async () => {
    const res = await app.request(`/api/digest/${MISSING}`);
    expect(res.status).toBe(404);
  });
});

describe('empty night', () => {
  it('page: nothing ran', async () => {
    const res = await app.request(`/digest/${EMPTY}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('nothing ran');
  });

  it('json: no rows, no bad lines', async () => {
    const res = await app.request(`/api/digest/${EMPTY}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.rows).toEqual([]);
    expect(body.badLines).toBe(0);
  });
});

describe('night with a bad line', () => {
  it('page: still 200, reports the unreadable line', async () => {
    const res = await app.request(`/digest/${BAD}`);
    const html = await res.text();
    expect(res.status).toBe(200);
    expect(html).toContain('1 line could not be read');
    expect(html).toContain('<td>a</td>');
    expect(html).toContain('<td>b</td>');
  });

  it('json: badLines 1 and the valid rows', async () => {
    const res = await app.request(`/api/digest/${BAD}`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.badLines).toBe(1);
    expect(body.rows.map((r) => r.job)).toEqual(['a', 'b']);
  });
});
