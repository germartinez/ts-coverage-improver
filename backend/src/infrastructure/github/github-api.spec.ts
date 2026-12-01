import { RepositoryName } from '../../domain/repository/repository-name.js';
import {
  GitHubUnavailableError,
  RepositoryNotOnGitHubError,
} from '../../domain/shared/upstream.errors.js';
import { GitHubApi } from './github-api.js';

const NAME = RepositoryName.parse('acme/lib');
const TOKEN = 'ghp_test_token_value';

describe('GitHubApi', () => {
  const fetchMock = vi.fn<typeof fetch>();

  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const sent = () => {
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    return {
      url: url instanceof Request ? url.url : url?.toString(),
      init,
      headers: new Headers(init?.headers),
    };
  };

  it('calls the repository API on api.github.com with the token as a bearer', async () => {
    await new GitHubApi(TOKEN).get(NAME, '/commits/HEAD', { accept: 'application/vnd.github.sha' });

    const { url, init, headers } = sent();
    expect(url).toBe('https://api.github.com/repos/acme/lib/commits/HEAD');
    expect(headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
    expect(headers.get('accept')).toBe('application/vnd.github.sha');
    expect(headers.get('x-github-api-version')).toBe('2022-11-28');
    expect(init?.redirect).toBe('follow');
  });

  it('sends no authorization header without a token', async () => {
    await new GitHubApi(undefined).get(NAME, '/git/trees/HEAD');

    expect(sent().headers.has('authorization')).toBe(false);
  });

  it('passes a manual redirect through, so a caller can check where it points', async () => {
    await new GitHubApi(TOKEN).get(NAME, '/tarball/abc', { redirect: 'manual' });

    expect(sent().init?.redirect).toBe('manual');
  });

  it('turns a network failure into GITHUB_UNAVAILABLE without the failure text', async () => {
    fetchMock.mockRejectedValue(new TypeError(`fetch failed for ${TOKEN}`));

    const error = await new GitHubApi(TOKEN).get(NAME, '/commits/HEAD').catch((e: unknown) => e);

    expect(error).toEqual(new GitHubUnavailableError('could not reach api.github.com'));
  });

  it('rethrows when the caller aborted, so a shutdown is not reported as an outage', async () => {
    const controller = new AbortController();
    controller.abort();
    const abort = new DOMException('aborted', 'AbortError');
    fetchMock.mockRejectedValue(abort);

    await expect(
      new GitHubApi(TOKEN).get(NAME, '/commits/HEAD', { signal: controller.signal }),
    ).rejects.toBe(abort);
  });

  describe('refused', () => {
    const github = new GitHubApi(TOKEN);
    const refuse = (response: Response) => {
      try {
        github.refused(response, NAME);
      } catch (error) {
        return error;
      }
      throw new Error('refused() returned');
    };

    it('reports a 404 as a repository that is not on GitHub', () => {
      expect(refuse(new Response(null, { status: 404 }))).toBeInstanceOf(
        RepositoryNotOnGitHubError,
      );
    });

    it.each([
      ['429', new Response(null, { status: 429 })],
      [
        '403 with no requests left',
        new Response(null, { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
      ],
    ])('reports %s as a rate limit', (_, response) => {
      expect(refuse(response)).toEqual(
        new GitHubUnavailableError('rate limit reached; try again later or set GITHUB_TOKEN'),
      );
    });

    it('reports other statuses by number only, never with the response body', () => {
      const error = refuse(new Response(`leaked ${TOKEN}`, { status: 500 }));

      expect(error).toEqual(new GitHubUnavailableError('GitHub answered 500'));
    });
  });
});
