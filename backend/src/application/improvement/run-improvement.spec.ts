import { DEFAULT_CANDIDATE_LIMITS } from '../../domain/improvement/candidate.js';
import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  Percentage,
} from '../../domain/coverage/coverage.js';
import {
  CoverageNotProducedError,
  DependencyInstallFailedError,
  NoTestRunnerError,
} from '../../domain/coverage/coverage.errors.js';
import {
  PublishForbiddenError,
  TestGenerationUnavailableError,
} from '../../domain/improvement/improvement.errors.js';
import { Improvement } from '../../domain/improvement/improvement.js';
import { ImprovementTarget } from '../../domain/improvement/improvement-target.js';
import { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';
import { Job } from '../../domain/job/job.js';
import { CommitSha } from '../../domain/repository/commit-sha.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { CoverageRunner, ScanSandbox, TestRun } from '../coverage/coverage-runner.js';
import type { JobStore } from '../job/job.store.js';
import type { Workspaces } from '../workspace/workspaces.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { TestVariableStore } from '../repository/test-variable.store.js';
import type { ImprovementStore } from './improvement.store.js';
import { CoverageMeasurement } from '../coverage/coverage-measurement.js';
import { BaselineMeasurement } from './baseline-measurement.js';
import { CandidateBuilder } from './candidate-builder.js';
import { CandidateValidator } from './candidate-validator.js';
import { PullRequestPublishing } from './pull-request-publishing.js';
import { RunImprovementUseCase } from './run-improvement.js';
import type { PullRequestPublisher } from './pull-request.publisher.js';
import type { TestGenerator } from './test-generator.js';

const SHA = CommitSha.parse('d'.repeat(40));
const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('acme/lib'),
  new Date(),
);

const counts = (covered: number, total: number) => ({
  statements: CoverageCount.of(covered, total),
  branches: CoverageCount.of(covered, total),
  functions: CoverageCount.of(covered, total),
  lines: CoverageCount.of(covered, total),
});

interface Options {
  readonly synced?: boolean;
  readonly reportMissing?: boolean;
  readonly failedTests?: number;
  readonly fingerprint?: string;
  readonly baselineRun?: TestRun;
  readonly baselineFailure?: Error;
  readonly targetInSnapshot?: boolean;
  readonly existingFiles?: readonly string[];
  readonly originals?: Readonly<Record<string, string>>;
  readonly generator?: TestGenerator['generate'];
  readonly validations?: readonly TestRun[];
  readonly installFails?: boolean;
  readonly variables?: Readonly<Record<string, string>>;
  readonly lockfile?: { path: string; content: string };
  readonly publish?: PullRequestPublisher['publish'];
}

const testRun = (covered: number, options: Partial<TestRun> = {}): TestRun => ({
  testCount: 13,
  failedTests: 0,
  failedSuites: 0,
  files: [
    FileCoverage.of('src/a.ts', counts(covered, 100)),
    FileCoverage.of('src/b.ts', counts(5, 10)),
  ],
  testFiles: [{ path: 'src/a.test.ts', tests: 1, failed: 0, suiteFailed: false, failures: [] }],
  ...options,
});

const GENERATED_TEST = "import { a } from './a';\n\ntest('a', () => expect(a()).toBe(1));\n";
const generated =
  (...files: { path: string; content: string }[]) =>
  () =>
    Promise.resolve({ files, discardedChanges: 0 });

function setup(options: Options = {}) {
  const job = Job.queue(crypto.randomUUID(), repository.id, 'improve', new Date(), 'src/a.ts');
  job.start(new Date());
  const improvement = Improvement.request(
    job.id,
    repository.id,
    ImprovementTarget.parse('src/a.ts'),
    new Date(),
  );
  const stages: string[] = [];
  const sync = Job.queue(crypto.randomUUID(), repository.id, 'sync', new Date());
  sync.start(new Date());
  sync.complete({ commitSha: SHA, fileCount: 3, byteCount: 30 }, new Date());
  const jobs = {
    saveRunning: vi.fn<JobStore['saveRunning']>((saved) => {
      if (saved.id === job.id)
        stages.push(`${saved.status}${saved.stage ? `:${saved.stage}` : ''}`);
      return Promise.resolve(true);
    }),
    findLatest: vi
      .fn<JobStore['findLatest']>()
      .mockResolvedValue(options.synced === false ? undefined : sync),
  };
  const report = CoverageReport.create(
    repository.id,
    SHA,
    [
      FileCoverage.of('src/a.ts', counts(70, 100), [{ start: 12, end: 20 }]),
      FileCoverage.of('src/b.ts', counts(5, 10)),
    ],
    new Date(),
    options.fingerprint ?? 'runner|env',
    { total: 12, failed: options.failedTests ?? 0, failedSuites: 0 },
  );
  const reports = {
    findByCommit: vi
      .fn<CoverageReportStore['findByCommit']>()
      .mockResolvedValue(options.reportMissing ? undefined : report),
    save: vi.fn<CoverageReportStore['save']>().mockResolvedValue(undefined),
  };
  const improvements = {
    findById: vi.fn<ImprovementStore['findById']>().mockResolvedValue(improvement),
    save: vi.fn<ImprovementStore['save']>().mockResolvedValue(undefined),
    saveWithRunningJob: vi.fn<ImprovementStore['saveWithRunningJob']>((_, saved) =>
      jobs.saveRunning(saved),
    ),
  } as unknown as ImprovementStore;
  const workspaces = {
    hasFile: vi.fn<Workspaces['hasFile']>((_, path) =>
      Promise.resolve(
        path === 'src/a.ts'
          ? (options.targetInSnapshot ?? true)
          : (options.existingFiles ?? []).includes(path),
      ),
    ),
    readText: vi.fn<Workspaces['readText']>((_, path) =>
      Promise.resolve(options.originals?.[path]),
    ),
  } as unknown as Workspaces;
  const variables = {
    environment: vi.fn<TestVariableStore['environment']>(() =>
      Promise.resolve({ values: options.variables ?? {}, fingerprint: 'env' }),
    ),
  } as unknown as TestVariableStore;
  const generate = vi.fn<TestGenerator['generate']>(
    options.generator ?? generated({ path: 'src/a.test.ts', content: GENERATED_TEST }),
  );
  const publish = vi.fn<PullRequestPublisher['publish']>(
    options.publish ??
      ((draft) =>
        Promise.resolve({
          number: 7,
          url: 'https://github.com/acme/lib/pull/7',
          branch: draft.branch,
          title: draft.title,
        })),
  );
  const validations = [...(options.validations ?? [testRun(80)])];
  const sandbox = {
    install: vi.fn<ScanSandbox['install']>(() =>
      options.installFails
        ? Promise.reject(new DependencyInstallFailedError('exit code 1'))
        : Promise.resolve({ lockfile: options.lockfile ?? null }),
    ),
    test: vi.fn<ScanSandbox['test']>(() => Promise.resolve(validations.shift() ?? testRun(80))),
    close: vi.fn<ScanSandbox['close']>().mockResolvedValue(undefined),
  };
  const baselineSandbox = {
    install: vi.fn<ScanSandbox['install']>().mockResolvedValue({ lockfile: null }),
    test: vi.fn<ScanSandbox['test']>(() =>
      Promise.resolve(options.baselineRun ?? testRun(70, { testCount: 12, testFiles: [] })),
    ),
    close: vi.fn<ScanSandbox['close']>().mockResolvedValue(undefined),
  };
  const runner = {
    fingerprint: 'runner',
    open: vi.fn<CoverageRunner['open']>((_, __, ___, overlay = []) => {
      if (overlay.length > 0) return Promise.resolve(sandbox);
      if (options.baselineFailure) return Promise.reject(options.baselineFailure);
      return Promise.resolve(baselineSandbox);
    }),
    release: vi.fn<CoverageRunner['release']>().mockResolvedValue(undefined),
  } as unknown as CoverageRunner;
  const policy = new CoveragePolicy(Percentage.of(80));
  const useCase = new RunImprovementUseCase(
    { findById: vi.fn().mockResolvedValue(repository) } as unknown as RepositoryStore,
    jobs as unknown as JobStore,
    improvements,
    workspaces,
    variables,
    {
      baseline: new BaselineMeasurement(new CoverageMeasurement(reports, runner, policy)),
      generator: { generate },
      candidates: new CandidateBuilder(workspaces, DEFAULT_CANDIDATE_LIMITS),
      validator: new CandidateValidator(runner),
      publishing: new PullRequestPublishing({ publish }),
    },
    {
      acceptance: { coverageThreshold: Percentage.of(80), minGain: Percentage.of(5) },
      maxFiles: DEFAULT_CANDIDATE_LIMITS.maxFiles,
    },
  );
  return {
    job,
    improvement,
    stages,
    jobs,
    sync,
    reports,
    generate,
    runner,
    sandbox,
    baselineSandbox,
    publish,
    improvements,
    useCase,
  };
}

const run = (context: ReturnType<typeof setup>, signal = new AbortController().signal) =>
  context.useCase.execute(context.job, signal).catch((error: unknown) => error);

describe('RunImprovementUseCase', () => {
  it('uses the latest synced commit, records the baseline, generates, validates and completes', async () => {
    const context = setup({ variables: { API_URL: 'http://localhost' } });

    const error = await run(context);

    expect(error).toBeUndefined();
    expect(context.stages).toEqual([
      'running:baselining',
      'running:generating',
      'running:validating',
      'running:publishing',
      'completed',
    ]);
    const request = context.generate.mock.calls[0]?.[0];
    expect(request?.targetFile).toBe('src/a.ts');
    expect(request?.commitSha.equals(SHA)).toBe(true);
    expect(request?.snapshotId).toBe(context.sync.id);
    expect(request?.maxFiles).toBe(DEFAULT_CANDIDATE_LIMITS.maxFiles);
    expect(request?.previous).toBeNull();
    expect([
      request?.baselineCoverage?.lines.covered,
      request?.baselineCoverage?.lines.total,
    ]).toEqual([70, 100]);
    expect(request?.uncoveredLines).toEqual([{ start: 12, end: 20 }]);
    expect([
      context.improvement.baseline?.totals.lines.covered,
      context.improvement.baseline?.totals.lines.total,
    ]).toEqual([75, 110]);
    expect(context.improvement.validation?.target?.lines.covered).toBe(80);
  });

  it('validates in a fresh sandbox of the synced commit with the candidate added, using the baseline variables', async () => {
    const context = setup({ variables: { API_URL: 'http://localhost' } });

    await run(context);

    expect(context.runner.open).toHaveBeenCalledWith(
      context.job.id,
      context.sync.id,
      expect.any(AbortSignal),
      [{ path: 'src/a.test.ts', content: GENERATED_TEST }],
      { key: context.sync.id },
    );
    expect(context.sandbox.install).toHaveBeenCalledOnce();
    expect(context.sandbox.test).toHaveBeenCalledWith(
      { API_URL: 'http://localhost' },
      expect.any(AbortSignal),
    );
    expect(context.sandbox.close).toHaveBeenCalledOnce();
  });

  it('measures a missing baseline itself, keeps its install for validation and releases it', async () => {
    const context = setup({ reportMissing: true, validations: [testRun(71), testRun(85)] });

    await run(context);

    const sync = context.sync.id;
    const calls = vi.mocked(context.runner.open).mock.calls;
    expect(calls.map((call) => call[3]?.length ?? 0)).toEqual([0, 1, 1]);
    for (const call of calls) expect(call[4]).toEqual({ key: sync });
    expect(context.reports.save.mock.calls[0]?.[0].environmentFingerprint).toBe('runner|env');
    expect(context.improvement.baseline?.tests).toEqual({ total: 12, failed: 0, failedSuites: 0 });
    expect(context.runner.release).toHaveBeenCalledWith({ key: sync });
  });

  it('reuses the stored report of the synced commit without running the baseline again', async () => {
    const context = setup();

    await run(context);

    expect(
      vi.mocked(context.runner.open).mock.calls.every((call) => (call[3]?.length ?? 0) > 0),
    ).toBe(true);
    expect(context.reports.save).not.toHaveBeenCalled();
  });

  it('releases the baseline install even when the improvement fails', async () => {
    const context = setup({
      generator: () => Promise.reject(new TestGenerationUnavailableError()),
    });

    await run(context);

    expect(context.runner.release).toHaveBeenCalledOnce();
  });

  it('does not sync: it fails with NOT_SYNCED when the repository has no completed sync', async () => {
    const context = setup({ synced: false });

    await run(context);

    expect(context.jobs.findLatest).toHaveBeenCalledWith(repository.id, 'sync', 'completed');
    expect(context.job.failure?.code).toBe('NOT_SYNCED');
    expect(context.runner.open).not.toHaveBeenCalled();
    expect(context.generate).not.toHaveBeenCalled();
  });

  it('fails before any generation when the target file is not in the synced commit', async () => {
    const context = setup({ targetInSnapshot: false });

    const error = await run(context);

    expect(context.job.failure?.code).toBe('TARGET_NOT_FOUND');
    expect(error).toBeInstanceOf(Error);
    expect(context.runner.open).not.toHaveBeenCalled();
    expect(context.generate).not.toHaveBeenCalled();
  });

  it('continues from a baseline with failing tests and tells the AI about them', async () => {
    const context = setup({ failedTests: 2, validations: [testRun(80, { failedTests: 2 })] });

    await run(context);

    expect(context.improvement.baseline?.tests).toEqual({ total: 12, failed: 2, failedSuites: 0 });
    expect(context.generate.mock.calls[0]?.[0].baselineTests).toEqual({
      total: 12,
      failed: 2,
      failedSuites: 0,
    });
    expect(context.job.status).toBe('completed');
  });

  it('continues from a baseline where no test ran, keeping that report', async () => {
    const context = setup({
      reportMissing: true,
      baselineRun: testRun(0, { testCount: 0, failedSuites: 2, files: [], testFiles: [] }),
    });

    await run(context);

    expect(context.improvement.baseline?.tests).toEqual({ total: 0, failed: 0, failedSuites: 2 });
    expect(context.improvement.baseline?.testRunner).toBe(true);
    expect(context.generate).toHaveBeenCalledOnce();
    expect(context.job.status).toBe('completed');
  });

  it('starts from 0% without a runner, so the AI sets one up', async () => {
    const context = setup({ baselineFailure: new NoTestRunnerError(), reportMissing: true });

    await run(context);

    expect(context.improvement.baseline).toMatchObject({
      target: null,
      tests: { total: 0, failed: 0, failedSuites: 0 },
      testRunner: false,
    });
    const request = context.generate.mock.calls[0]?.[0];
    expect(request?.baselineCoverage).toBeNull();
    expect(request?.uncoveredLines).toBeNull();
    expect(context.job.status).toBe('completed');
  });

  it('starts from 0% when the run produced no coverage and no report was saved', async () => {
    const context = setup({
      baselineFailure: new CoverageNotProducedError('exit code 1, no results were written'),
      reportMissing: true,
    });

    await run(context);

    expect(context.improvement.baseline?.target).toBeNull();
    expect(context.improvement.baseline?.testRunner).toBe(true);
    expect(context.job.status).toBe('completed');
  });

  it('stops with BASELINE_FAILED when the baseline cannot be measured at all', async () => {
    const context = setup({
      baselineFailure: new DependencyInstallFailedError('exit code 1'),
      reportMissing: true,
    });

    await run(context);

    expect(context.job.failure).toEqual({
      code: 'BASELINE_FAILED',
      message:
        'The baseline test run could not be measured: Installing the repository dependencies failed: exit code 1',
    });
    expect(context.generate).not.toHaveBeenCalled();
  });

  it('accepts a Jest setup next to an existing package.json, validated with the tests', async () => {
    const manifest = '{"name":"lib","devDependencies":{}}';
    const withJest = '{"name":"lib","devDependencies":{"jest":"^30.0.0"}}';
    const config = "module.exports = { testEnvironment: 'node' };\n";
    const context = setup({
      baselineFailure: new NoTestRunnerError(),
      reportMissing: true,
      existingFiles: ['package.json'],
      originals: { 'package.json': manifest },
      generator: generated(
        { path: 'package.json', content: withJest },
        { path: 'jest.config.cjs', content: config },
        { path: 'src/a.test.ts', content: GENERATED_TEST },
      ),
    });

    await run(context);

    expect(context.job.status).toBe('completed');
    expect(context.runner.open).toHaveBeenCalledWith(
      context.job.id,
      context.sync.id,
      expect.any(AbortSignal),
      [
        { path: 'jest.config.cjs', content: config },
        { path: 'package.json', content: withJest },
        { path: 'src/a.test.ts', content: GENERATED_TEST },
      ],
      { key: context.sync.id },
    );
  });

  it('rejects a config file that is not next to an existing package.json', async () => {
    const context = setup({
      generator: generated(
        { path: 'src/jest.config.cjs', content: 'module.exports = {};' },
        { path: 'src/a.test.ts', content: GENERATED_TEST },
      ),
    });

    await run(context);

    expect(context.job.failure?.code).toBe('PATCH_REJECTED');
    expect(context.job.failure?.message).toContain(
      'src/jest.config.cjs must be placed next to an existing package.json',
    );
  });

  it('lets the AI repair a setup whose dependencies do not install', async () => {
    const manifest = '{"name":"lib"}';
    const context = setup({
      installFails: true,
      existingFiles: ['package.json'],
      originals: { 'package.json': manifest },
      generator: generated(
        { path: 'package.json', content: '{"name":"lib","devDependencies":{"jest":"^99.0.0"}}' },
        { path: 'src/a.test.ts', content: GENERATED_TEST },
      ),
    });

    await run(context);

    expect(context.generate).toHaveBeenCalledTimes(2);
    expect(context.job.failure?.code).toBe('SETUP_FAILED');
    const feedback = context.generate.mock.calls[1]?.[0].previous?.feedback;
    expect(feedback?.problem).toContain('installing the dependencies failed');
  });

  it('measures the baseline again when the stored report was made with other settings', async () => {
    const context = setup({ fingerprint: 'other-runner|env' });

    await run(context);

    expect(vi.mocked(context.runner.open).mock.calls[0]?.[3]).toEqual([]);
    expect(context.reports.save.mock.calls[0]?.[0].environmentFingerprint).toBe('runner|env');
    expect(context.generate).toHaveBeenCalledOnce();
  });

  it('measures the baseline and validates with the same test variables', async () => {
    const context = setup({ reportMissing: true, variables: { API_URL: 'http://localhost' } });

    await run(context);

    expect(context.baselineSandbox.test).toHaveBeenCalledWith(
      { API_URL: 'http://localhost' },
      expect.any(AbortSignal),
    );
    expect(context.sandbox.test).toHaveBeenCalledWith(
      { API_URL: 'http://localhost' },
      expect.any(AbortSignal),
    );
  });

  it('records new and edited test files as the candidate', async () => {
    const original = "test('old', () => expect(1).toBe(1));\n";
    const context = setup({
      existingFiles: ['src/a.test.ts'],
      originals: { 'src/a.test.ts': original },
      generator: generated(
        { path: 'test/a.test.ts', content: GENERATED_TEST },
        { path: 'src/a.test.ts', content: `${original}${GENERATED_TEST}` },
      ),
      validations: [
        testRun(80, {
          testFiles: [
            { path: 'src/a.test.ts', tests: 2, failed: 0, suiteFailed: false, failures: [] },
            { path: 'test/a.test.ts', tests: 1, failed: 0, suiteFailed: false, failures: [] },
          ],
        }),
      ],
    });

    await run(context);

    expect(context.improvement.candidate?.files.map((file) => [file.path, file.change])).toEqual([
      ['src/a.test.ts', 'modified'],
      ['test/a.test.ts', 'created'],
    ]);
    expect(context.job.status).toBe('completed');
  });

  it('fails with AI_NO_TESTS when the AI changed no test file', async () => {
    const context = setup({ generator: generated() });

    await run(context);

    expect(context.job.failure?.code).toBe('AI_NO_TESTS');
    expect(context.improvement.candidate).toBeNull();
  });

  it.each([
    ['a focused test', { path: 'src/a.test.ts', content: "test.only('a', () => {});" }],
    ['a file that is not a test', { path: 'src/helper.ts', content: 'export {};' }],
    ['a path outside the repository', { path: '../a.test.ts', content: GENERATED_TEST }],
    ['a hidden folder', { path: '.github/a.test.ts', content: GENERATED_TEST }],
  ])('rejects %s with PATCH_REJECTED after one repair attempt', async (_, file) => {
    const context = setup({ generator: generated(file) });

    await run(context);

    expect(context.job.failure?.code).toBe('PATCH_REJECTED');
    expect(context.generate).toHaveBeenCalledTimes(2);
    const previous = context.generate.mock.calls[1]?.[0].previous;
    expect(previous?.files).toEqual([file]);
    expect(previous?.feedback.files).toEqual([]);
    expect(previous?.feedback.problem).toMatch(/^The generated tests were rejected: /);
    expect(context.runner.open).not.toHaveBeenCalled();
  });

  it('rejects an edited test file whose original cannot be read', async () => {
    const context = setup({ existingFiles: ['src/a.test.ts'] });

    await run(context);

    expect(context.job.failure).toEqual({
      code: 'PATCH_REJECTED',
      message:
        'The generated tests were rejected: the original src/a.test.ts could not be read as text',
    });
  });

  it('rejects the candidate when the AI also changed, created or deleted other files', async () => {
    const context = setup({
      generator: () =>
        Promise.resolve({
          files: [{ path: 'src/a.test.ts', content: GENERATED_TEST }],
          discardedChanges: 2,
        }),
    });

    await run(context);

    expect(context.job.failure?.code).toBe('PATCH_REJECTED');
    expect(context.job.failure?.message).toContain(
      'the AI changed, created or deleted 2 files that are not test files',
    );
    expect(context.improvement.candidate).toBeNull();
  });

  it('repairs once with sanitized feedback from the independent run, then accepts', async () => {
    const context = setup({
      variables: { API_TOKEN: 'synthetic-secret' },
      validations: [
        testRun(70, {
          failedTests: 1,
          testFiles: [
            {
              path: 'src/a.test.ts',
              tests: 2,
              failed: 1,
              suiteFailed: false,
              failures: ['a: expected synthetic-secret to be 1'],
            },
          ],
        }),
        testRun(85),
      ],
    });

    await run(context);

    expect(context.stages).toEqual([
      'running:baselining',
      'running:generating',
      'running:validating',
      'running:repairing',
      'running:validating',
      'running:publishing',
      'completed',
    ]);
    const previous = context.generate.mock.calls[1]?.[0].previous;
    expect(previous?.files).toEqual([{ path: 'src/a.test.ts', content: GENERATED_TEST }]);
    expect(previous?.feedback).toEqual({
      problem: 'The generated tests failed: 1 of 2 tests in src/a.test.ts failed',
      targetLines: { covered: 70, total: 100 },
      files: [
        {
          path: 'src/a.test.ts',
          ran: true,
          tests: 2,
          failed: 1,
          failures: ['a: expected [redacted] to be 1'],
        },
      ],
    });
    expect(context.improvement.validation?.target?.lines.covered).toBe(85);
  });

  it('fails with the second rejection when the repair does not help either', async () => {
    const context = setup({ validations: [testRun(71), testRun(72)] });

    await run(context);

    expect(context.generate).toHaveBeenCalledTimes(2);
    expect(context.job.failure?.code).toBe('NO_COVERAGE_GAIN');
    expect(context.job.failure?.message).toContain('from 70.00% (70 of 100) to 72.00% (72 of 100)');
    expect(context.improvement.validation).toBeNull();
  });

  it('reports a validation run that cannot be measured as VALIDATION_FAILED, without a repair', async () => {
    const context = setup({ installFails: true });

    await run(context);

    expect(context.job.failure).toEqual({
      code: 'VALIDATION_FAILED',
      message:
        'The generated tests could not be validated: Installing the repository dependencies failed: exit code 1',
    });
    expect(context.generate).toHaveBeenCalledOnce();
    expect(context.sandbox.close).toHaveBeenCalledOnce();
  });

  it('fails with AI_UNAVAILABLE while no generator is configured', async () => {
    const context = setup({
      generator: () => Promise.reject(new TestGenerationUnavailableError()),
    });

    await run(context);

    expect(context.job.failure).toEqual({
      code: 'AI_UNAVAILABLE',
      message: 'AI test generation is not configured',
    });
  });

  it('leaves the job running when interrupted by shutdown, so it is recovered', async () => {
    const controller = new AbortController();
    const context = setup({
      generator: () => {
        controller.abort();
        return Promise.reject(new Error('aborted'));
      },
    });

    await run(context, controller.signal);

    expect(context.job.status).toBe('running');
  });

  it('opens a pull request with the accepted files and the regenerated lockfile', async () => {
    const manifest = '{"name":"lib"}';
    const withJest = '{"name":"lib","devDependencies":{"jest":"^30.0.0"}}';
    const context = setup({
      existingFiles: ['package.json'],
      originals: { 'package.json': manifest },
      lockfile: { path: 'package-lock.json', content: '{"lockfileVersion":3}' },
      generator: generated(
        { path: 'package.json', content: withJest },
        { path: 'src/a.test.ts', content: GENERATED_TEST },
      ),
    });

    await run(context);

    const draft = context.publish.mock.calls[0]?.[0];
    expect(draft?.repository.fullName).toBe('acme/lib');
    expect(draft?.baseCommitSha.equals(SHA)).toBe(true);
    expect(draft?.branch).toBe(`ts-coverage-improver/src-a-ts-${context.job.id.slice(0, 8)}`);
    expect(draft?.title).toBe('test: improve coverage of src/a.ts');
    expect(draft?.files).toEqual([
      { path: 'package.json', content: withJest },
      { path: 'src/a.test.ts', content: GENERATED_TEST },
      { path: 'package-lock.json', content: '{"lockfileVersion":3}' },
    ]);
    expect(draft?.body).toContain('| Lines | 70.00% (70/100) | 80.00% (80/100) |');
    expect(draft?.body).toContain('- `package-lock.json` (updated by the package manager');
    expect(context.improvement.pullRequest?.number).toBe(7);
    expect(context.job.status).toBe('completed');
  });

  it('keeps the accepted tests when publishing fails, and publishes them on the next run', async () => {
    const context = setup({
      publish: () =>
        Promise.reject(new PublishForbiddenError('acme/lib', 'the token needs write access')),
    });

    await run(context);

    expect(context.job.failure?.code).toBe('PUBLISH_FORBIDDEN');
    expect(context.stages.at(-1)).toBe('failed:publishing');
    expect(context.improvement.validation).not.toBeNull();

    const retry = Job.queue(crypto.randomUUID(), repository.id, 'improve', new Date(), 'src/a.ts');
    retry.start(new Date());
    context.publish.mockImplementation((draft) =>
      Promise.resolve({
        number: 9,
        url: 'https://github.com/acme/lib/pull/9',
        branch: draft.branch,
        title: draft.title,
      }),
    );
    await context.useCase.execute(retry, new AbortController().signal);

    expect(context.generate).toHaveBeenCalledOnce();
    expect(context.sandbox.test).toHaveBeenCalledOnce();
    expect(context.improvement.pullRequest?.number).toBe(9);
    expect(retry.status).toBe('completed');
  });

  it('completes without publishing again when the pull request is already recorded', async () => {
    const context = setup();
    await run(context);
    const again = Job.queue(crypto.randomUUID(), repository.id, 'improve', new Date(), 'src/a.ts');
    again.start(new Date());

    await context.useCase.execute(again, new AbortController().signal);

    expect(context.publish).toHaveBeenCalledOnce();
    expect(again.status).toBe('completed');
  });
});
