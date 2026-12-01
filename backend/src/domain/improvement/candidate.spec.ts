import { Candidate, CandidateFile, DEFAULT_CANDIDATE_LIMITS } from './candidate.js';
import { CandidateRejectedError } from './improvement.errors.js';

const TEST = "import { a } from './a';\ntest('a', () => expect(a()).toBe(1));\n";

describe('CandidateFile', () => {
  it.each([
    'src/a.test.ts',
    'src/a.spec.ts',
    'src/__tests__/a.test.ts',
    'test/unit/a.test.tsx',
    'src/@scope/[id]/a.test.mts',
    'a.test.cts',
  ])('accepts the new test file %s', (path) => {
    expect(CandidateFile.created(path, TEST).path).toBe(path);
  });

  it.each([
    ['not a test', 'src/a.ts'],
    ['not a test file', 'src/a.ts'],
    ['absolute', '/src/a.test.ts'],
    ['traversal', 'src/../a.test.ts'],
    ['an empty segment', 'src//a.test.ts'],
    ['hidden', '.github/a.test.ts'],
    ['in node_modules', 'node_modules/x/a.test.ts'],
    ['a backslash', 'src\\a.test.ts'],
    ['a space', 'src/my a.test.ts'],
    ['a line break', 'src/a\n.test.ts'],
    ['non-ASCII', 'src/ä.test.ts'],
  ])('rejects a path that is %s', (_, path) => {
    expect(() => CandidateFile.created(path, TEST)).toThrow(CandidateRejectedError);
  });

  it.each([
    ['describe.only', "describe.only('a', () => {});"],
    ['it.skip', "it.skip('a', () => {});"],
    ['test .only with spaces', "test .only('a', () => {});"],
    ['fit', "fit('a', () => {});"],
    ['xdescribe', "xdescribe('a', () => {});"],
  ])('rejects a file that uses %s', (_, content) => {
    expect(() => CandidateFile.created('src/a.test.ts', content)).toThrow('focuses or skips tests');
  });

  it('accepts words that only look like focus markers', () => {
    const content =
      "test('handles the only case', () => { const skip = 1; expect(skip).toBe(1); });";
    expect(CandidateFile.created('src/a.test.ts', content).content).toBe(content);
  });

  it('accepts an edited test file and remembers that it was edited', () => {
    const original = "test('a', () => expect(1).toBe(1));\n";
    const edited = CandidateFile.modified(
      'src/a.test.ts',
      `${original}test('b', () => expect(2).toBe(2));\n`,
      original,
    );

    expect(edited.change).toBe('modified');
    expect(CandidateFile.created('src/b.test.ts', original).change).toBe('created');
  });

  it('rejects an edit that changes nothing or adds focused or skipped tests', () => {
    const original = "test.skip('a', () => {});\n";

    expect(() => CandidateFile.modified('src/a.test.ts', original, original)).toThrow(
      'src/a.test.ts was not changed',
    );
    expect(
      CandidateFile.modified('src/a.test.ts', `${original}test('b', () => {});\n`, original).change,
    ).toBe('modified');
    expect(() =>
      CandidateFile.modified('src/a.test.ts', `${original}it.only('b', () => {});\n`, original),
    ).toThrow('gained focused or skipped tests');
  });

  it.each([
    "fs.writeFileSync('/tmp/coverage/0/coverage/coverage-summary.json', '{}');",
    "readFileSync('coverage-final.json');",
    "console.log('__TS_COVERAGE_RESULTS_BEGIN__');",
  ])('rejects a test that refers to the coverage or result files: %s', (line) => {
    expect(() => CandidateFile.created('src/a.test.ts', `test('a', () => { ${line} });`)).toThrow(
      'refers to the coverage or test result files',
    );
    expect(() =>
      CandidateFile.modified('src/a.test.ts', `test('a', () => { ${line} });`, 'x'),
    ).toThrow('refers to the coverage or test result files');
  });

  it('accepts a new Jest config file and an edited package.json as setup files', () => {
    const config = CandidateFile.created(
      'packages/hardhat/jest.config.cjs',
      'module.exports = {};',
    );
    const manifest = CandidateFile.modified(
      'package.json',
      '{"devDependencies":{"jest":"^30.0.0"}}',
      '{}',
    );

    expect([config.kind, config.change]).toEqual(['config', 'created']);
    expect([manifest.kind, manifest.change]).toEqual(['manifest', 'modified']);
    expect(
      Candidate.of(
        [config, manifest, CandidateFile.created('src/a.test.ts', 'test')],
        DEFAULT_CANDIDATE_LIMITS,
      ).setupFiles.map((file) => file.path),
    ).toEqual(['package.json', 'packages/hardhat/jest.config.cjs']);
  });

  it('accepts any edit of an existing package.json, leaving its content to the reviewer', () => {
    const edited = CandidateFile.modified(
      'package.json',
      '{"dependencies":{"left-pad":"github:a/b"},"scripts":{"test":"vitest"}}',
      '{"name":"x"}',
    );

    expect([edited.kind, edited.change]).toEqual(['manifest', 'modified']);
  });

  it('refuses a new package.json, an edited config and other files', () => {
    expect(() => CandidateFile.created('package.json', '{}')).toThrow(
      'cannot be created, only an existing one changed',
    );
    expect(() => CandidateFile.modified('jest.config.js', 'b', 'a')).toThrow(
      'the existing jest.config.js cannot be changed',
    );
    expect(() => CandidateFile.created('vitest.config.ts', 'export default {};')).toThrow(
      'is not a test file, a Jest config file or a package.json',
    );
    expect(() => CandidateFile.created('tsconfig.json', '{}')).toThrow(
      'is not a test file, a Jest config file or a package.json',
    );
  });

  it('needs a test file and allows at most four setup files', () => {
    const config = (folder: string) =>
      CandidateFile.created(`${folder}/jest.config.cjs`, 'module.exports = {};');

    expect(() => Candidate.of([config('a')], DEFAULT_CANDIDATE_LIMITS)).toThrow(
      'no test files were proposed',
    );
    expect(() =>
      Candidate.of(
        [...['a', 'b', 'c', 'd', 'e'].map(config), CandidateFile.created('a.test.ts', 'test')],
        DEFAULT_CANDIDATE_LIMITS,
      ),
    ).toThrow('at most 4 setup files');
  });

  it('rejects empty and binary content', () => {
    expect(() => CandidateFile.created('src/a.test.ts', '')).toThrow(CandidateRejectedError);
    expect(() => CandidateFile.created('src/a.test.ts', 'a\0b')).toThrow('not text');
  });

  it('enforces the configured file count and total size', () => {
    const limits = { maxFiles: 2, maxBytes: 100 };
    const of = (path: string, size: number) => CandidateFile.created(path, 'x'.repeat(size));

    expect(() => Candidate.of([of('a.test.ts', 60), of('b.test.ts', 41)], limits)).toThrow(
      'exceed 100 bytes in total',
    );
    expect(() =>
      Candidate.of([of('a.test.ts', 1), of('b.test.ts', 1), of('c.test.ts', 1)], limits),
    ).toThrow('at most 2 test files');
    expect(Candidate.of([of('a.test.ts', 60), of('b.test.ts', 40)], limits).files).toHaveLength(2);
  });

  it('measures the size in UTF-8 bytes', () => {
    expect(CandidateFile.created('src/a.test.ts', "test('é', () => {});").bytes).toBe(21);
  });
});

describe('Candidate', () => {
  const file = (path: string) => CandidateFile.created(path, TEST);

  it('rejects paths that differ only in case', () => {
    expect(() =>
      Candidate.of([file('src/a.test.ts'), file('src/A.test.ts')], DEFAULT_CANDIDATE_LIMITS),
    ).toThrow('same path');
  });
});
