import { CommitSha } from '../../domain/repository/commit-sha.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import { RepositoryEmptyError } from '../../domain/repository/repository.errors.js';
import { GitHubUnavailableError } from '../../domain/shared/upstream.errors.js';
import { GitHubApi } from './github-api.js';
import { GitHubRepositoryArchiveSource } from './github-repository-archive.source.js';

const NAME = RepositoryName.parse('acme/lib');
const SHA = CommitSha.parse('a'.repeat(40));
const TOKEN = 'ghp_test_token_value';
const CODELOAD = `https://codeload.github.com/acme/lib/legacy.tar.gz/${SHA.value}`;

const redirectTo = (location: string, status = 302) =>
  new Response(null, { status, headers: { location } });

describe('GitHubRepositoryArchiveSource', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const source = new GitHubRepositoryArchiveSource(new GitHubApi(TOKEN));
  const signal = new AbortController().signal;

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  const call = (index: number) => {
    const [url, init] = fetchMock.mock.calls[index] ?? [];
    return {
      url: url instanceof Request ? url.url : url?.toString(),
      init,
      headers: new Headers(init?.headers),
    };
  };

  describe('resolveCommit', () => {
    it('asks for the HEAD commit SHA', async () => {
      fetchMock.mockResolvedValue(new Response(`${SHA.value}\n`));

      const sha = await source.resolveCommit(NAME, signal);

      expect(sha.equals(SHA)).toBe(true);
      expect(call(0).url).toBe('https://api.github.com/repos/acme/lib/commits/HEAD');
      expect(call(0).headers.get('accept')).toBe('application/vnd.github.sha');
    });

    it('reports an empty repository (409)', async () => {
      fetchMock.mockResolvedValue(new Response(null, { status: 409 }));

      await expect(source.resolveCommit(NAME, signal)).rejects.toBeInstanceOf(RepositoryEmptyError);
    });

    it('refuses a body that is not a commit SHA, without repeating it', async () => {
      fetchMock.mockResolvedValue(new Response('<html>not a sha</html>'));

      await expect(source.resolveCommit(NAME, signal)).rejects.toEqual(
        new GitHubUnavailableError('unexpected commit response'),
      );
    });
  });

  describe('download', () => {
    it('follows the redirect to codeload itself, without forwarding the token', async () => {
      const archive = new Response('tar.gz bytes');
      fetchMock.mockResolvedValueOnce(redirectTo(CODELOAD)).mockResolvedValueOnce(archive);

      const body = await source.download(NAME, SHA, signal);

      expect(await new Response(body).text()).toBe('tar.gz bytes');
      const api = call(0);
      expect(api.url).toBe(`https://api.github.com/repos/acme/lib/tarball/${SHA.value}`);
      expect(api.init?.redirect).toBe('manual');
      expect(api.headers.get('authorization')).toBe(`Bearer ${TOKEN}`);
      const download = call(1);
      expect(download.url).toBe(CODELOAD);
      expect(download.init?.redirect).toBe('error');
      expect(download.headers.has('authorization')).toBe(false);
      expect(JSON.stringify(download.init)).not.toContain(TOKEN);
    });

    it.each([
      ['another host', 'https://evil.example/acme/lib.tar.gz'],
      ['a look-alike host', 'https://codeload.github.com.evil.example/x.tar.gz'],
      ['plain http', `http://codeload.github.com/acme/lib/legacy.tar.gz/${SHA.value}`],
      ['a relative location', '/acme/lib/legacy.tar.gz'],
      ['no location', ''],
    ])('refuses a redirect to %s and never fetches it', async (_, location) => {
      fetchMock.mockResolvedValueOnce(redirectTo(location));

      await expect(source.download(NAME, SHA, signal)).rejects.toEqual(
        new GitHubUnavailableError('unexpected archive location'),
      );
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('refuses an API answer that is not a redirect', async () => {
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 200 }));

      await expect(source.download(NAME, SHA, signal)).rejects.toEqual(
        new GitHubUnavailableError('GitHub answered 200'),
      );
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('reports a failed archive download by status only', async () => {
      fetchMock
        .mockResolvedValueOnce(redirectTo(CODELOAD))
        .mockResolvedValueOnce(new Response('internal details', { status: 503 }));

      await expect(source.download(NAME, SHA, signal)).rejects.toEqual(
        new GitHubUnavailableError('codeload.github.com answered 503'),
      );
    });

    it('reports an unreachable codeload without the network error text', async () => {
      fetchMock
        .mockResolvedValueOnce(redirectTo(CODELOAD))
        .mockRejectedValueOnce(new TypeError('redirect mode is set to error'));

      await expect(source.download(NAME, SHA, signal)).rejects.toEqual(
        new GitHubUnavailableError('could not download the archive from codeload.github.com'),
      );
    });
  });
});
