import { CommitSha } from '../../domain/repository/commit-sha.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import { RepositoryNotOnGitHubError } from '../../domain/shared/upstream.errors.js';
import { GitHubApi } from './github-api.js';
import { GitHubRepositoryFilesSource } from './github-repository-files.source.js';

const NAME = RepositoryName.parse('acme/lib');

describe('GitHubRepositoryFilesSource', () => {
  const fetchMock = vi.fn<typeof fetch>();
  const source = new GitHubRepositoryFilesSource(new GitHubApi(undefined));

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('lists the blobs of the commit tree and passes on truncation', async () => {
    fetchMock.mockResolvedValue(
      Response.json({
        truncated: true,
        tree: [
          { path: 'src', type: 'tree' },
          { path: 'src/a.ts', type: 'blob' },
          { path: 'vendor/lib', type: 'commit' },
        ],
      }),
    );
    const sha = CommitSha.parse('b'.repeat(40));

    const listing = await source.listFiles(NAME, sha);

    expect(listing).toEqual({ files: [{ path: 'src/a.ts' }], truncated: true });
    expect(String(fetchMock.mock.calls[0]?.[0] as string | URL | undefined)).toBe(
      `https://api.github.com/repos/acme/lib/git/trees/${sha.value}?recursive=1`,
    );
  });

  it('lists nothing for an empty repository (409)', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 409 }));

    expect(await source.listFiles(NAME)).toEqual({ files: [], truncated: false });
  });

  it('reports a repository GitHub does not know', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 404 }));

    await expect(source.listFiles(NAME)).rejects.toBeInstanceOf(RepositoryNotOnGitHubError);
  });
});
