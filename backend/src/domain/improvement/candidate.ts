import { CandidateRejectedError } from './improvement.errors.js';
import { MANIFEST_FILE, manifestChangeProblem, SETUP_CONFIG_FILE } from './setup-change.js';

export interface CandidateLimits {
  readonly maxFiles: number;
  readonly maxBytes: number;
}

export const DEFAULT_CANDIDATE_LIMITS: CandidateLimits = { maxFiles: 5, maxBytes: 200_000 };
const MAX_PATH_LENGTH = 512;

const SEGMENT = /^[\w@+\-[\]().]+$/;
export const TEST_FILE = /\.(?:test|spec)\.(?:ts|tsx|mts|cts)$/;
const FOCUSED_OR_SKIPPED =
  /\b(?:describe|it|test|suite|context)\s*\.\s*(?:only|skip)\b|\b(?:fdescribe|fit|xdescribe|xit|xtest)\s*\(/;
const RESULT_FILES =
  /__TS_COVERAGE_RESULTS_|coverage-summary\.json|coverage-final\.json|\/tmp\/coverage\b/;
export const MAX_SETUP_FILES = 4;
const TEST_TITLE = /\b(?:it|test)\s*\(\s*(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g;

function testTitles(content: string): Map<string, number> {
  const titles = new Map<string, number>();
  for (const match of content.matchAll(TEST_TITLE)) {
    const title = `${match[1]}${match[2]}`;
    titles.set(title, (titles.get(title) ?? 0) + 1);
  }
  return titles;
}

function droppedTests(original: string, content: string): number {
  const kept = testTitles(content);
  let dropped = 0;
  for (const [title, count] of testTitles(original)) {
    dropped += Math.max(0, count - (kept.get(title) ?? 0));
  }
  return dropped;
}

export type CandidateChange = 'created' | 'modified';
export type CandidateFileKind = 'test' | 'config' | 'manifest';

export function candidateFileKind(path: string): CandidateFileKind | null {
  const name = path.split('/').at(-1) ?? '';
  if (TEST_FILE.test(name)) return 'test';
  if (SETUP_CONFIG_FILE.test(name)) return 'config';
  if (name === MANIFEST_FILE) return 'manifest';
  return null;
}

function rejectPath(path: string): string | null {
  const segments = path.split('/');
  if (path.length === 0 || path.length > MAX_PATH_LENGTH) return 'the path is empty or too long';
  if (segments.some((segment) => !SEGMENT.test(segment) || /^\.+$/.test(segment))) {
    return 'the path has characters or segments that are not allowed';
  }
  if (segments.some((segment) => segment.startsWith('.') || segment === 'node_modules')) {
    return 'files cannot be placed in hidden folders or node_modules';
  }
  if (!candidateFileKind(path)) {
    return `${path} is not a test file, a Jest config file or a package.json`;
  }
  return null;
}

function focusedOrSkipped(content: string): number {
  return content.match(new RegExp(FOCUSED_OR_SKIPPED.source, 'g'))?.length ?? 0;
}

function checkContent(path: string, content: string): void {
  const pathProblem = rejectPath(path);
  if (pathProblem) throw new CandidateRejectedError(pathProblem);
  if (content.length === 0) throw new CandidateRejectedError(`${path} is empty`);
  if (content.includes('\0')) throw new CandidateRejectedError(`${path} is not text`);
}

function checkResultFiles(path: string, content: string, original = ''): void {
  if (RESULT_FILES.test(content) && !RESULT_FILES.test(original)) {
    throw new CandidateRejectedError(`${path} refers to the coverage or test result files`);
  }
}

export class CandidateFile {
  private constructor(
    readonly path: string,
    readonly content: string,
    readonly change: CandidateChange,
  ) {}

  static created(path: string, content: string): CandidateFile {
    checkContent(path, content);
    if (candidateFileKind(path) === 'manifest') {
      throw new CandidateRejectedError(`${path} cannot be created, only an existing one changed`);
    }
    if (focusedOrSkipped(content) > 0) {
      throw new CandidateRejectedError(`${path} focuses or skips tests (.only, .skip)`);
    }
    checkResultFiles(path, content);
    return new CandidateFile(path, content, 'created');
  }

  static modified(path: string, content: string, original: string): CandidateFile {
    checkContent(path, content);
    if (content === original) throw new CandidateRejectedError(`${path} was not changed`);
    const kind = candidateFileKind(path);
    if (kind === 'config') {
      throw new CandidateRejectedError(`the existing ${path} cannot be changed`);
    }
    if (kind === 'manifest') {
      const problem = manifestChangeProblem(original, content);
      if (problem) throw new CandidateRejectedError(`${path}: ${problem}`);
      return new CandidateFile(path, content, 'modified');
    }
    if (focusedOrSkipped(content) > focusedOrSkipped(original)) {
      throw new CandidateRejectedError(`${path} gained focused or skipped tests (.only, .skip)`);
    }
    checkResultFiles(path, content, original);
    const dropped = droppedTests(original, content);
    if (dropped > 0) {
      throw new CandidateRejectedError(
        `${path} removed or renamed ${dropped} existing tests; existing tests must be kept`,
      );
    }
    return new CandidateFile(path, content, 'modified');
  }

  static restore(path: string, content: string, change: CandidateChange): CandidateFile {
    return new CandidateFile(path, content, change);
  }

  get kind(): CandidateFileKind {
    return candidateFileKind(this.path) ?? 'test';
  }

  get bytes(): number {
    return new TextEncoder().encode(this.content).length;
  }
}

export class Candidate {
  private constructor(readonly files: readonly CandidateFile[]) {}

  get tests(): readonly CandidateFile[] {
    return this.files.filter((file) => file.kind === 'test');
  }

  get setupFiles(): readonly CandidateFile[] {
    return this.files.filter((file) => file.kind !== 'test');
  }

  static of(files: readonly CandidateFile[], limits: CandidateLimits): Candidate {
    const tests = files.filter((file) => file.kind === 'test');
    if (tests.length === 0) throw new CandidateRejectedError('no test files were proposed');
    if (tests.length > limits.maxFiles) {
      throw new CandidateRejectedError(`at most ${limits.maxFiles} test files can be proposed`);
    }
    if (files.length - tests.length > MAX_SETUP_FILES) {
      throw new CandidateRejectedError(`at most ${MAX_SETUP_FILES} setup files can be changed`);
    }
    const bytes = files.reduce((total, file) => total + file.bytes, 0);
    if (bytes > limits.maxBytes) {
      throw new CandidateRejectedError(`the files exceed ${limits.maxBytes} bytes in total`);
    }
    const seen = new Set<string>();
    for (const file of files) {
      const key = file.path.toLowerCase();
      if (seen.has(key)) throw new CandidateRejectedError('two files have the same path');
      seen.add(key);
    }
    return new Candidate([...files].sort((a, b) => a.path.localeCompare(b.path)));
  }

  static restore(files: readonly CandidateFile[]): Candidate {
    return new Candidate(files);
  }
}
