import { DEFAULT_CANDIDATE_LIMITS } from '../../domain/improvement/candidate.js';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { CandidateRejectedError } from '../../domain/improvement/improvement.errors.js';
import { extractBetween } from '../sandbox/docker-steps.js';
import {
  EXTRACT_BEGIN,
  EXTRACT_END,
  EXTRACT_SCRIPT,
  extractScriptArgs,
  parseExtracted,
} from './candidate-extraction.js';

const TEST = "test('a', () => expect(1).toBe(1));\n";

describe('candidate extraction script', () => {
  let src: string;
  let work: string;

  beforeEach(async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'extract-'));
    src = path.join(root, 'src');
    work = path.join(root, 'work');
    for (const dir of [src, work]) {
      await fs.mkdir(path.join(dir, 'lib'), { recursive: true });
      await fs.writeFile(path.join(dir, 'lib', 'a.ts'), 'export const a = 1;\n');
      await fs.writeFile(path.join(dir, 'package.json'), '{}');
    }
  });

  afterEach(() => fs.rm(path.dirname(src), { recursive: true, force: true }));

  const extract = (maxBytes = 200_000) => {
    const output = execFileSync(
      process.execPath,
      ['-e', EXTRACT_SCRIPT, src, work, String(maxBytes), '5', EXTRACT_BEGIN, EXTRACT_END],
      { encoding: 'utf8' },
    );
    return extractBetween(output, EXTRACT_BEGIN, EXTRACT_END) ?? '';
  };

  it('reports new test files with their content and counts every other change', async () => {
    await fs.writeFile(path.join(work, 'lib', 'a.test.ts'), TEST);
    await fs.writeFile(path.join(work, 'lib', 'helper.ts'), 'export {};\n');
    await fs.writeFile(path.join(work, 'lib', 'a.ts'), 'export const a = 2;\n');
    await fs.mkdir(path.join(work, 'node_modules', 'x'), { recursive: true });
    await fs.writeFile(path.join(work, 'node_modules', 'x', 'b.test.ts'), TEST);
    await fs.symlink('/etc/passwd', path.join(work, 'lib', 'link.test.ts'));

    const extracted = parseExtracted(extract(), DEFAULT_CANDIDATE_LIMITS);

    expect(extracted.tests).toEqual([{ path: 'lib/a.test.ts', content: TEST }]);
    expect(extracted.discarded).toBe(3);
  });

  it('reports edited test files and counts deleted files', async () => {
    await fs.writeFile(path.join(src, 'lib', 'a.test.ts'), TEST);
    await fs.writeFile(path.join(work, 'lib', 'a.test.ts'), `${TEST}${TEST}`);
    await fs.writeFile(path.join(src, 'lib', 'same.test.ts'), TEST);
    await fs.writeFile(path.join(work, 'lib', 'same.test.ts'), TEST);
    await fs.rm(path.join(work, 'package.json'));

    const extracted = parseExtracted(extract(), DEFAULT_CANDIDATE_LIMITS);

    expect(extracted.tests).toEqual([{ path: 'lib/a.test.ts', content: `${TEST}${TEST}` }]);
    expect(extracted.discarded).toBe(1);
  });

  it('reports a changed package.json and new runner config files as setup candidates', async () => {
    await fs.writeFile(path.join(work, 'package.json'), '{"devDependencies":{}}');
    await fs.writeFile(path.join(work, 'lib', 'jest.config.cjs'), 'module.exports = {};');
    await fs.writeFile(path.join(work, 'lib', 'vitest.config.ts'), 'export default {};');
    await fs.writeFile(path.join(work, 'lib', 'a.test.ts'), TEST);
    await fs.writeFile(path.join(work, 'tsconfig.json'), '{}');

    const extracted = parseExtracted(extract(), DEFAULT_CANDIDATE_LIMITS);

    expect(extracted.tests.map((file) => file.path).sort()).toEqual([
      'lib/a.test.ts',
      'lib/jest.config.cjs',
      'package.json',
    ]);
    expect(extracted.discarded).toBe(2);
  });

  it('counts a deleted test file as a forbidden change', async () => {
    await fs.writeFile(path.join(src, 'lib', 'a.test.ts'), TEST);

    expect(parseExtracted(extract(), DEFAULT_CANDIDATE_LIMITS)).toEqual({
      tests: [],
      discarded: 1,
    });
  });

  it('reports nothing when the AI changed nothing', () => {
    expect(parseExtracted(extract(), DEFAULT_CANDIDATE_LIMITS)).toEqual({
      tests: [],
      discarded: 0,
    });
  });

  it('rejects a test file over the size limit without reading it', async () => {
    await fs.writeFile(path.join(work, 'lib', 'a.test.ts'), TEST);

    const json = extract(10);

    expect(JSON.parse(json)).toMatchObject({ tests: [{ path: 'lib/a.test.ts', content: null }] });
    expect(() => parseExtracted(json, DEFAULT_CANDIDATE_LIMITS)).toThrow('too large');
  });

  it('rejects more test files than can be proposed', async () => {
    for (let index = 0; index < 8; index++) {
      await fs.writeFile(path.join(work, 'lib', `a${index}.test.ts`), TEST);
    }

    expect(() => parseExtracted(extract(), DEFAULT_CANDIDATE_LIMITS)).toThrow(
      CandidateRejectedError,
    );
  });
});

describe('parseExtracted', () => {
  const encoded = (bytes: Buffer) =>
    JSON.stringify({
      tests: [{ path: 'a.test.ts', size: bytes.length, content: bytes.toString('base64') }],
      modified: 0,
      other: 0,
      deleted: 0,
      truncated: false,
      tooManyTests: false,
    });

  it('rejects content that is not UTF-8', () => {
    expect(() =>
      parseExtracted(encoded(Buffer.from([0xff, 0xfe, 0x00])), DEFAULT_CANDIDATE_LIMITS),
    ).toThrow('not UTF-8');
  });

  it('refuses output with unexpected fields', () => {
    expect(() =>
      parseExtracted(
        JSON.stringify({
          tests: [],
          modified: 0,
          other: 0,
          deleted: 0,
          truncated: false,
          tooManyTests: false,
          x: 1,
        }),
        DEFAULT_CANDIDATE_LIMITS,
      ),
    ).toThrow();
  });

  it('passes the container paths and markers as arguments, not inside the script', () => {
    const args = extractScriptArgs(DEFAULT_CANDIDATE_LIMITS);
    expect(args.slice(0, 2)).toEqual(['node', '-e']);
    expect(args.slice(3)).toEqual(['/src', '/work', '200000', '9', EXTRACT_BEGIN, EXTRACT_END]);
  });
});
