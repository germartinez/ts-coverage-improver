import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Improvement, Job } from './api';
import { repositoryQueries } from './queries';

const context = { signal: new AbortController().signal } as never;
const withData = (data: unknown) => ({ state: { data } }) as never;

function stubFetch(status: number, body: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const job = (status: Job['status']) => ({ status }) as Job;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('latestImprovement', () => {
  const options = repositoryQueries.latestImprovement('repo-1', 'src/a b.ts');

  it('asks for the improvements of one file and keeps the newest', async () => {
    const fetch = stubFetch(200, { items: [{ id: 'newest' }, { id: 'older' }] });

    await expect(options.queryFn?.(context)).resolves.toEqual({ id: 'newest' });
    expect(fetch.mock.calls[0]?.[0]).toBe(
      '/api/v1/repositories/repo-1/improvements?path=src%2Fa+b.ts',
    );
  });

  it('returns null when the file has never been improved', async () => {
    stubFetch(200, { items: [] });

    await expect(options.queryFn?.(context)).resolves.toBeNull();
  });

  it('polls only while the improvement job is queued or running', () => {
    const interval = options.refetchInterval as (query: never) => number | false;
    const improvement = (status: Job['status']) => ({ job: job(status) }) as Improvement;

    expect(interval(withData(improvement('queued')))).toBeGreaterThan(0);
    expect(interval(withData(improvement('running')))).toBeGreaterThan(0);
    expect(interval(withData(improvement('failed')))).toBe(false);
    expect(interval(withData(improvement('completed')))).toBe(false);
    expect(interval(withData(null))).toBe(false);
  });
});

describe('latestSync', () => {
  const options = repositoryQueries.latestSync('repo-1');

  it('returns null when the repository has never been synced', async () => {
    stubFetch(404, { statusCode: 404, code: 'JOB_NOT_FOUND', message: 'No sync yet' });

    await expect(options.queryFn?.(context)).resolves.toBeNull();
  });

  it('still fails on other errors', async () => {
    stubFetch(502, { statusCode: 502, code: 'GITHUB_UNAVAILABLE', message: 'GitHub is down' });

    await expect(options.queryFn?.(context)).rejects.toThrow('GitHub is down');
  });
});

describe('paged lists', () => {
  it('looks one file up by its exact path', async () => {
    const fetch = stubFetch(200, {
      commitSha: 'abc',
      items: [{ path: 'src/a.ts' }],
      total: 1,
      limit: 1,
      offset: 0,
      truncated: false,
    });

    await expect(repositoryQueries.file('repo-1', 'src/a.ts').queryFn?.(context)).resolves.toEqual({
      commitSha: 'abc',
      file: { path: 'src/a.ts' },
    });
    expect(fetch.mock.calls[0]?.[0]).toBe(
      '/api/v1/repositories/repo-1/files?limit=1&offset=0&path=src%2Fa.ts',
    );
  });
});
