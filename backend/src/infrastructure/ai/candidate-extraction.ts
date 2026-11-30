import { z } from 'zod';
import {
  type CandidateLimits,
  MAX_SETUP_FILES,
  TEST_FILE,
} from '../../domain/improvement/candidate.js';
import { MANIFEST_FILE, SETUP_CONFIG_FILE } from '../../domain/improvement/setup-change.js';
import { CandidateRejectedError } from '../../domain/improvement/improvement.errors.js';

export const EXTRACT_BEGIN = '__TS_COVERAGE_CANDIDATE_BEGIN__';
export const EXTRACT_END = '__TS_COVERAGE_CANDIDATE_END__';

export const EXTRACT_SCRIPT = `
const fs = require('fs');
const path = require('path');
const [, src, work, maxBytesArg, maxTestsArg, begin, end] = process.argv;
const maxBytes = Number(maxBytesArg);
const maxTests = Number(maxTestsArg);
const TEST = new RegExp(${JSON.stringify(TEST_FILE.source)});
const CONFIG = new RegExp(${JSON.stringify(SETUP_CONFIG_FILE.source)});
const MANIFEST = ${JSON.stringify(MANIFEST_FILE)};
const allowed = (name) => TEST.test(name) || CONFIG.test(name) || name === MANIFEST;
const SKIP = new Set(['node_modules', '.git']);
const MAX_ENTRIES = 200000;
const result = { tests: [], modified: 0, other: 0, deleted: 0, truncated: false, tooManyTests: false };
let entries = 0;
const lstat = (file) => { try { return fs.lstatSync(file); } catch { return null; } };
const same = (a, b, size) => b.isFile() && b.size === size &&
  fs.readFileSync(path.join(work, a)).equals(fs.readFileSync(path.join(src, a)));
const take = (relative, size) => {
  if (result.tests.length >= maxTests) { result.tooManyTests = true; return; }
  const content = size <= maxBytes
    ? fs.readFileSync(path.join(work, relative)).toString('base64') : null;
  result.tests.push({ path: relative, size, content });
};
const walk = (rel) => {
  let list;
  try { list = fs.readdirSync(path.join(work, rel), { withFileTypes: true }); } catch { return; }
  for (const entry of list) {
    if (++entries > MAX_ENTRIES) { result.truncated = true; return; }
    const relative = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) { if (!SKIP.has(entry.name)) walk(relative); continue; }
    if (!entry.isFile()) { result.other++; continue; }
    const size = fs.lstatSync(path.join(work, relative)).size;
    const original = lstat(path.join(src, relative));
    if (original) {
      if (same(relative, original, size)) continue;
      if (allowed(entry.name)) take(relative, size); else result.modified++;
      continue;
    }
    if (!allowed(entry.name)) { result.other++; continue; }
    take(relative, size);
  }
};
const missing = (rel) => {
  let list;
  try { list = fs.readdirSync(path.join(src, rel), { withFileTypes: true }); } catch { return; }
  for (const entry of list) {
    if (++entries > MAX_ENTRIES) { result.truncated = true; return; }
    const relative = rel ? rel + '/' + entry.name : entry.name;
    if (entry.isDirectory()) { if (!SKIP.has(entry.name)) missing(relative); continue; }
    if (!lstat(path.join(work, relative))) result.deleted++;
  }
};
walk('');
missing('');
console.log(begin);
console.log(JSON.stringify(result));
console.log(end);
`;

function maxExtracted(limits: CandidateLimits): number {
  return limits.maxFiles + MAX_SETUP_FILES;
}

export function extractScriptArgs(limits: CandidateLimits): string[] {
  return [
    'node',
    '-e',
    EXTRACT_SCRIPT,
    '/src',
    '/work',
    String(limits.maxBytes),
    String(maxExtracted(limits)),
    EXTRACT_BEGIN,
    EXTRACT_END,
  ];
}

const extractedSchema = (limits: CandidateLimits) =>
  z.strictObject({
    tests: z
      .array(
        z.strictObject({
          path: z.string().max(1024),
          size: z.number().int().nonnegative(),
          content: z.string().nullable(),
        }),
      )
      .max(maxExtracted(limits)),
    modified: z.number().int().nonnegative(),
    other: z.number().int().nonnegative(),
    deleted: z.number().int().nonnegative(),
    truncated: z.boolean(),
    tooManyTests: z.boolean(),
  });

export interface ExtractedTest {
  readonly path: string;
  readonly content: string;
}

export interface Extracted {
  readonly tests: readonly ExtractedTest[];
  readonly discarded: number;
}

export function parseExtracted(json: string, limits: CandidateLimits): Extracted {
  const parsed = extractedSchema(limits).parse(JSON.parse(json));
  if (parsed.tooManyTests) {
    throw new CandidateRejectedError(
      `the AI changed more than ${maxExtracted(limits)} test and setup files`,
    );
  }
  if (parsed.truncated) {
    throw new CandidateRejectedError('the workspace has too many files to check');
  }
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const tests = parsed.tests.map((test) => {
    if (test.content === null) {
      throw new CandidateRejectedError('a generated test file is too large');
    }
    let content: string;
    try {
      content = decoder.decode(Buffer.from(test.content, 'base64'));
    } catch {
      throw new CandidateRejectedError('a generated test file is not UTF-8 text');
    }
    return { path: test.path, content };
  });
  return { tests, discarded: parsed.modified + parsed.other + parsed.deleted };
}
