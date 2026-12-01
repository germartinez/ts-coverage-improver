import type { PullRequestDraft } from '../../application/improvement/pull-request.publisher.js';
import { CommitSha } from '../../domain/repository/commit-sha.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import { GitHubApi } from './github-api.js';
import { GitHubPullRequestPublisher } from './github-pull-request.publisher.js';

const TOKEN = 'ghp_test_token_value';
const BASE = 'a'.repeat(40);
const TREE = 'b'.repeat(40);
const NEW_TREE = 'c'.repeat(40);
const COMMIT = 'd'.repeat(40);
const BRANCH = 'ts-coverage-improver/src-a-ts-12345678';
const BLOB = 'e'.repeat(40);

const draft: PullRequestDraft = {
  repository: RepositoryName.parse('acme/lib'),
  baseCommitSha: CommitSha.parse(BASE),
  branch: BRANCH,
  title: 'test: improve coverage of src/a.ts',
  body: 'body',
  commitMessage: 'test: improve coverage of src/a.ts',
  files: [{ path: 'src/a.test.ts', content: "test('a', () => {});\n" }],
};

type Route = (body: unknown) => Response;

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

describe('GitHubPullRequestPublisher', () => {
  const calls: { method: string; path: string; body: unknown }[] = [];
  let routes: Record<string, Route>;

  beforeEach(() => {
    calls.length = 0;
    routes = {
      'GET /repos/acme/lib': () => json({ default_branch: 'main', permissions: { push: true } }),
      [`GET /repos/acme/lib/git/ref/heads/${BRANCH}`]: () => json({ message: 'Not Found' }, 404),
      [`GET /repos/acme/lib/git/commits/${BASE}`]: () =>
        json({ tree: { sha: TREE }, message: 'base', parents: [] }),
      [`GET /repos/acme/lib/git/commits/${COMMIT}`]: () =>
        json({ tree: { sha: NEW_TREE }, message: draft.commitMessage, parents: [{ sha: BASE }] }),
      'POST /repos/acme/lib/git/blobs': () => json({ sha: BLOB }, 201),
      'POST /repos/acme/lib/git/trees': () => json({ sha: NEW_TREE }, 201),
      'POST /repos/acme/lib/git/commits': () => json({ sha: COMMIT }, 201),
      'POST /repos/acme/lib/git/refs': () => json({ ref: `refs/heads/${BRANCH}` }, 201),
      'GET /repos/acme/lib/pulls': () => json([]),
      'POST /repos/acme/lib/pulls': () =>
        json(
          { number: 12, html_url: 'https://github.com/acme/lib/pull/12', title: draft.title },
          201,
        ),
    };
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = new URL(input instanceof Request ? input.url : input.toString());
        const method = init?.method ?? 'GET';
        const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
        calls.push({ method, path: `${url.pathname}${url.search}`, body });
        const route = routes[`${method} ${url.pathname}`];
        return Promise.resolve(route ? route(body) : json({ message: 'Not Found' }, 404));
      }),
    );
  });

  afterEach(() => vi.unstubAllGlobals());

  const publisher = () => new GitHubPullRequestPublisher(new GitHubApi(TOKEN));
  const signal = () => new AbortController().signal;

  it('commits the files on a new branch from the validated commit and opens a pull request', async () => {
    const published = await publisher().publish(draft, signal());

    expect(published).toEqual({
      number: 12,
      url: 'https://github.com/acme/lib/pull/12',
      branch: BRANCH,
      title: draft.title,
    });
    const body = (method: string, path: string) =>
      calls.find((call) => call.method === method && call.path.startsWith(path))?.body;
    expect(body('POST', '/repos/acme/lib/git/blobs')).toEqual({
      content: Buffer.from("test('a', () => {});\n").toString('base64'),
      encoding: 'base64',
    });
    expect(body('POST', '/repos/acme/lib/git/trees')).toEqual({
      base_tree: TREE,
      tree: [{ path: 'src/a.test.ts', mode: '100644', type: 'blob', sha: BLOB }],
    });
    expect(body('POST', '/repos/acme/lib/git/commits')).toEqual({
      message: draft.commitMessage,
      tree: NEW_TREE,
      parents: [BASE],
    });
    expect(body('POST', '/repos/acme/lib/git/refs')).toEqual({
      ref: `refs/heads/${BRANCH}`,
      sha: COMMIT,
    });
    expect(body('POST', '/repos/acme/lib/pulls')).toEqual({
      title: draft.title,
      body: 'body',
      head: BRANCH,
      base: 'main',
    });
    expect(calls.map((call) => call.method).filter((method) => method === 'PATCH')).toEqual([]);
  });

  it('reuses the branch and the pull request of an earlier attempt, without writing', async () => {
    routes[`GET /repos/acme/lib/git/ref/heads/${BRANCH}`] = () => json({ object: { sha: COMMIT } });
    routes['GET /repos/acme/lib/pulls'] = () =>
      json([
        { number: 5, html_url: 'https://github.com/acme/lib/pull/5', title: 'Renamed on GitHub' },
      ]);

    const published = await publisher().publish(draft, signal());

    expect(published.number).toBe(5);
    expect(published.title).toBe('Renamed on GitHub');
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
    expect(calls.find((call) => call.path.startsWith('/repos/acme/lib/pulls?'))?.path).toBe(
      `/repos/acme/lib/pulls?state=open&head=${encodeURIComponent(`acme:${BRANCH}`)}`,
    );
  });

  it('refuses to reuse a branch that holds other commits', async () => {
    const other = 'f'.repeat(40);
    routes[`GET /repos/acme/lib/git/ref/heads/${BRANCH}`] = () => json({ object: { sha: other } });
    routes[`GET /repos/acme/lib/git/commits/${other}`] = () =>
      json({ tree: { sha: TREE }, message: 'someone else', parents: [{ sha: COMMIT }] });

    await expect(publisher().publish(draft, signal())).rejects.toThrow(
      'already exists and does not hold only the generated commit',
    );
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('needs a token before calling GitHub', async () => {
    const withoutToken = new GitHubPullRequestPublisher(new GitHubApi(undefined));
    await expect(withoutToken.publish(draft, signal())).rejects.toMatchObject({
      code: 'PUBLISH_UNAVAILABLE',
    });
    expect(calls).toEqual([]);
  });

  it('explains which access the token lacks, without the token', async () => {
    routes['POST /repos/acme/lib/git/blobs'] = () => json({ message: 'Not Found' }, 404);

    const error = await publisher()
      .publish(draft, signal())
      .catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'PUBLISH_FORBIDDEN' });
    expect(String((error as Error).message)).toContain('public_repo or repo scope');
    expect(String((error as Error).message)).not.toContain(TOKEN);
  });

  it('refuses early when the token cannot push', async () => {
    routes['GET /repos/acme/lib'] = () =>
      json({ default_branch: 'main', permissions: { push: false } });

    await expect(publisher().publish(draft, signal())).rejects.toMatchObject({
      code: 'PUBLISH_FORBIDDEN',
    });
    expect(calls.filter((call) => call.method !== 'GET')).toEqual([]);
  });

  it('reports a rate limit and unexpected answers as PUBLISH_FAILED', async () => {
    routes['POST /repos/acme/lib/pulls'] = () =>
      new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0' } });
    await expect(publisher().publish(draft, signal())).rejects.toThrow('rate limit');

    routes['POST /repos/acme/lib/pulls'] = () => json({ number: 'x' }, 201);
    await expect(publisher().publish(draft, signal())).rejects.toMatchObject({
      code: 'PUBLISH_FAILED',
    });
  });
});
