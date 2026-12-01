import type { TestFileResult, TestRun } from '../../application/coverage/coverage-runner.js';
import {
  CoverageCount,
  FileCoverage,
  type LineRange,
  MAX_UNCOVERED_RANGES,
} from '../../domain/coverage/coverage.js';

import { oneLine } from './docker-steps.js';

export { extractBetween } from './docker-steps.js';

const CONTAINER_ROOT = '/work/';
const MAX_TEST_FILES = 10_000;
const MAX_FAILURES_PER_FILE = 5;
const MAX_FAILURE_LENGTH = 300;

interface MetricSummary {
  readonly covered?: unknown;
  readonly total?: unknown;
}

interface TestResults {
  readonly numTotalTests?: unknown;
  readonly numFailedTests?: unknown;
  readonly numFailedTestSuites?: unknown;
  readonly testResults?: unknown;
}

interface PrintedRun {
  readonly summary?: unknown;
  readonly results?: TestResults | null;
  readonly uncovered?: unknown;
}

export function parseTestRun(json: string): TestRun {
  const parsed = JSON.parse(json) as { runs?: unknown };
  const runs: PrintedRun[] = Array.isArray(parsed.runs) ? (parsed.runs as PrintedRun[]) : [];
  let testCount = 0;
  let failedTests = 0;
  let failedSuites = 0;
  const files = new Map<string, FileCoverage>();
  const testFiles = new Map<string, TestFileResult>();
  for (const run of runs) {
    const results = run.results ?? {};
    testCount += count(results.numTotalTests);
    failedTests += count(results.numFailedTests);
    failedSuites += failedFiles(results.testResults) ?? count(results.numFailedTestSuites);
    collectTestFiles(results.testResults, testFiles);
    const uncovered = isRecord(run.uncovered) ? run.uncovered : {};
    const measured = run.summary ? parseCoverageSummary(JSON.stringify(run.summary)) : [];
    for (const file of measured) {
      const ranges = toLineRanges(uncovered[CONTAINER_ROOT + file.path]);
      files.set(file.path, FileCoverage.of(file.path, file.metrics, ranges));
    }
  }
  return {
    testCount,
    failedTests,
    failedSuites,
    files: [...files.values()],
    testFiles: [...testFiles.values()],
  };
}

function failedFiles(value: unknown): number | null {
  if (!Array.isArray(value)) return null;
  const suites = (value as unknown[]).filter(isRecord);
  if (!suites.some((suite) => typeof suite.status === 'string')) return null;
  return suites.filter((suite) => suite.status === 'failed').length;
}

function collectTestFiles(value: unknown, into: Map<string, TestFileResult>): void {
  if (!Array.isArray(value)) return;
  for (const suite of value as unknown[]) {
    if (into.size >= MAX_TEST_FILES) return;
    if (!isRecord(suite) || typeof suite.name !== 'string') continue;
    if (!suite.name.startsWith(CONTAINER_ROOT)) continue;
    const path = suite.name.slice(CONTAINER_ROOT.length);
    const assertions = Array.isArray(suite.assertionResults)
      ? (suite.assertionResults as unknown[]).filter(isRecord)
      : [];
    const ran = assertions.filter((test) => test.status === 'passed' || test.status === 'failed');
    const failedTests = ran.filter((test) => test.status === 'failed');
    const failures = failedTests.flatMap((test) =>
      failureLine(test.fullName ?? test.title, test.failureMessages),
    );
    const suiteFailed = suite.status === 'failed' && failedTests.length === 0;
    if (suiteFailed) failures.push(...failureLine(null, [suite.message, suite.failureMessage]));
    const previous = into.get(path);
    into.set(path, {
      path,
      tests: (previous?.tests ?? 0) + ran.length,
      failed: (previous?.failed ?? 0) + failedTests.length,
      suiteFailed: (previous?.suiteFailed ?? false) || suiteFailed,
      failures: [...(previous?.failures ?? []), ...failures].slice(0, MAX_FAILURES_PER_FILE),
    });
  }
}

function failureLine(title: unknown, messages: unknown): string[] {
  const list = Array.isArray(messages) ? (messages as unknown[]) : [messages];
  const message = list.find((item): item is string => typeof item === 'string' && item !== '');
  const name = typeof title === 'string' ? oneLine(title) : '';
  const text = [name, message ? oneLine(message) : ''].filter(Boolean).join(': ');
  return text === '' ? [] : [truncate(text)];
}

function truncate(text: string): string {
  const characters = [...text];
  return characters.length > MAX_FAILURE_LENGTH
    ? `${characters.slice(0, MAX_FAILURE_LENGTH - 1).join('')}…`
    : text;
}

export function toLineRanges(value: unknown): LineRange[] | null {
  if (!Array.isArray(value)) return null;
  const ranges: LineRange[] = [];
  for (const item of value) {
    if (!Array.isArray(item) || item.length !== 2) return null;
    const [start, end] = item as unknown[];
    if (!isLineNumber(start) || !isLineNumber(end) || end < start) return null;
    ranges.push({ start, end });
  }
  ranges.sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged.slice(0, MAX_UNCOVERED_RANGES);
}

function isLineNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

export function parseCoverageSummary(json: string): FileCoverage[] {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null) return [];
  const files: FileCoverage[] = [];
  for (const [file, summary] of Object.entries(parsed as Record<string, unknown>)) {
    if (!file.startsWith(CONTAINER_ROOT) || typeof summary !== 'object' || summary === null) {
      continue;
    }
    const metrics = summary as Record<string, MetricSummary | undefined>;
    files.push(
      FileCoverage.of(file.slice(CONTAINER_ROOT.length), {
        statements: toCount(metrics.statements),
        branches: toCount(metrics.branches),
        functions: toCount(metrics.functions),
        lines: toCount(metrics.lines),
      }),
    );
  }
  return files;
}

function toCount(metric: MetricSummary | undefined): CoverageCount {
  const covered = metric?.covered;
  const total = metric?.total;
  if (typeof covered !== 'number' || typeof total !== 'number') {
    throw new MalformedCoverageError();
  }
  return CoverageCount.of(covered, total);
}

export class MalformedCoverageError extends Error {
  constructor() {
    super('The coverage summary is malformed');
    this.name = 'MalformedCoverageError';
  }
}
