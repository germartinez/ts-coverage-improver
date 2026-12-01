import { RepositoryName } from './repository-name.js';
import { InvalidRepositoryNameError } from './repository.errors.js';

describe('RepositoryName', () => {
  it.each([
    ['vitejs/vite', 'vitejs', 'vite'],
    ['  vitejs/vite  ', 'vitejs', 'vite'],
    ['https://github.com/vitejs/vite', 'vitejs', 'vite'],
    ['https://github.com/vitejs/vite/', 'vitejs', 'vite'],
    ['https://github.com/sindresorhus/slugify.git', 'sindresorhus', 'slugify'],
    ['a-b/c.d_e', 'a-b', 'c.d_e'],
  ])('parses %j', (input, owner, repo) => {
    const name = RepositoryName.parse(input);
    expect(name.owner).toBe(owner);
    expect(name.repo).toBe(repo);
  });

  it.each([
    '',
    'vite',
    'owner/',
    '/repo',
    'a/b/c',
    '-bad/repo',
    'bad-/repo',
    'a/..',
    'https://gitlab.com/a/b',
  ])('rejects %j', (input) => {
    expect(() => RepositoryName.parse(input)).toThrow(InvalidRepositoryNameError);
  });

  it('compares names case-insensitively', () => {
    expect(RepositoryName.parse('ViteJS/Vite').equals(RepositoryName.parse('vitejs/vite'))).toBe(
      true,
    );
    expect(RepositoryName.parse('vitejs/vite').equals(RepositoryName.parse('vitejs/other'))).toBe(
      false,
    );
  });
});
