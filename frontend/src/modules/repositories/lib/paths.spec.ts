import { describe, expect, it } from 'vitest';
import type { Repository } from '../api/api';
import { filePagePath, fileUrl } from './paths';

const repository = { htmlUrl: 'https://github.com/acme/widgets' } as Repository;

describe('paths', () => {
  it('encodes each segment of a file path but keeps the slashes', () => {
    expect(filePagePath('repo-1', 'src/a b/#hash?.ts')).toBe(
      '/repositories/repo-1/files/src/a%20b/%23hash%3F.ts',
    );
  });

  it('links a file at the synced commit, or at HEAD before the first sync', () => {
    expect(fileUrl(repository, 'src/sum.ts', 'a'.repeat(40))).toBe(
      `https://github.com/acme/widgets/blob/${'a'.repeat(40)}/src/sum.ts`,
    );
    expect(fileUrl(repository, 'src/sum.ts', null)).toBe(
      'https://github.com/acme/widgets/blob/HEAD/src/sum.ts',
    );
  });
});
