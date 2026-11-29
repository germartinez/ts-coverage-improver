import {
  CoverageNotProducedError,
  DependencyInstallFailedError,
  NoTestRunnerError,
  NotSyncedError,
  TestsNotRunError,
} from '../../domain/coverage/coverage.errors.js';
import type { CoverageReport, LineRange } from '../../domain/coverage/coverage.js';
import {
  Candidate,
  CandidateFile,
  candidateFileKind,
  type CandidateLimits,
} from '../../domain/improvement/candidate.js';
import {
  BaselineFailedError,
  CandidateRejectedError,
  ImprovementNotFoundError,
  NoTestsGeneratedError,
  RepairableRejectionError,
  SetupFailedError,
  TargetNotInSnapshotError,
  ValidationFailedError,
} from '../../domain/improvement/improvement.errors.js';
import type { Improvement } from '../../domain/improvement/improvement.js';
import { PullRequest } from '../../domain/improvement/pull-request.js';
import type { AcceptancePolicy } from '../../domain/improvement/validation.js';
import { JobAlreadyActiveError } from '../../domain/job/job.errors.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { RepositoryName } from '../../domain/repository/repository-name.js';
import { Job, type JobStage, type JobType, toJobFailure } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import { DomainError } from '../../domain/shared/domain-error.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { CoverageRunner, InstallResult, TestRun } from '../coverage/coverage-runner.js';
import { baselineFingerprint } from '../job/baseline-fingerprint.js';
import { failUnfinishedJob } from '../job/fail-unfinished-job.js';
import type { JobRunner } from '../job/job-runner.js';
import type { JobStore } from '../job/job.store.js';
import { redact, redactError } from '../job/redact.js';
import type { Workspaces } from '../job/workspaces.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { TestEnvironment, TestVariableStore } from '../repository/test-variable.store.js';
import type { ImprovementStore } from './improvement.store.js';
import type { PullRequestPublisher } from './pull-request.publisher.js';
import { pullRequestText } from './pull-request-text.js';
import type {
  PreviousAttempt,
  RepairFeedback,
  TestGenerationRequest,
  TestGenerationResult,
  TestGenerator,
} from './test-generator.js';

const MAX_ATTEMPTS = 2;

interface MeasuredBaseline {
  readonly commitSha: CommitSha;
  readonly report: CoverageReport | null;
  readonly testRunner: boolean;
}

export interface InlineScanRunner {
  execute(
    job: Job,
    signal: AbortSignal,
    environment: TestEnvironment,
    options: { readonly reuseFailing: boolean; readonly keepInstall: boolean },
  ): Promise<void>;
}

export interface InlineRunners {
  readonly sync: JobRunner;
  readonly scan: InlineScanRunner;
}

export class RunImprovementUseCase implements JobRunner {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly improvements: ImprovementStore,
    private readonly reports: CoverageReportStore,
    private readonly workspaces: Workspaces,
    private readonly variables: TestVariableStore,
    private readonly runner: CoverageRunner,
    private readonly inline: InlineRunners,
    private readonly generator: TestGenerator,
    private readonly acceptance: AcceptancePolicy,
    private readonly candidateLimits: CandidateLimits,
    private readonly publisher: PullRequestPublisher,
  ) {}

  async execute(job: Job, signal: AbortSignal): Promise<void> {
    let secrets: readonly string[] = [];
    try {
      const improvement = await this.improvements.findById(job.id);
      if (!improvement) throw new ImprovementNotFoundError(job.id);
      const repository = await this.repositories.findById(job.repositoryId);
      if (!repository) throw new RepositoryNotFoundError(job.repositoryId);

      if (!improvement.validation) {
        await this.improve(job, improvement, signal, (values) => {
          secrets = values;
        });
      }
      await this.publish(job, improvement, repository.name, signal);

      job.complete(null, new Date());
      await this.jobs.saveRunning(job);
    } catch (error) {
      redactError(error, secrets);
      if (!signal.aborted && job.status === 'running') {
        job.fail(toJobFailure(error), new Date());
        await this.jobs.saveRunning(job);
      }
      throw error;
    }
  }

  private async publish(
    job: Job,
    improvement: Improvement,
    repository: RepositoryName,
    signal: AbortSignal,
  ): Promise<void> {
    await this.enter(job, 'publishing');
    if (improvement.pullRequest) return;
    const { baseline, candidate, validation } = improvement;
    if (!baseline || !candidate || !validation) {
      throw new BaselineFailedError('the improvement has no accepted tests to publish');
    }
    const text = pullRequestText(improvement);
    const published = await this.publisher.publish(
      {
        repository,
        baseCommitSha: baseline.commitSha,
        ...text,
        files: [
          ...candidate.files.map(({ path, content }) => ({ path, content })),
          ...(validation.lockfile ? [validation.lockfile] : []),
        ],
      },
      signal,
    );
    improvement.recordPullRequest(
      PullRequest.of(published.number, published.url, published.branch, published.title),
    );
    await this.improvements.save(improvement);
  }

  private async improve(
    job: Job,
    improvement: Improvement,
    signal: AbortSignal,
    onSecrets: (values: readonly string[]) => void,
  ): Promise<void> {
    await this.enter(job, 'syncing');
    const sync = await this.runInline(job.repositoryId, 'sync', this.inline.sync, signal);
    if (!sync.result) throw new NotSyncedError(job.repositoryId);
    try {
      if (!(await this.workspaces.hasFile(sync.id, improvement.target.path))) {
        throw new TargetNotInSnapshotError(improvement.target.path);
      }

      await this.enter(job, 'baselining');
      const environment = await this.variables.environment(job.repositoryId);
      const secrets = Object.values(environment.values);
      onSecrets(secrets);
      const baseline = await this.baseline(job.repositoryId, sync, environment, signal);
      const report = baseline.report;
      if (report) improvement.recordBaseline(report);
      else improvement.recordUnmeasuredBaseline(baseline.commitSha, baseline.testRunner);
      await this.improvements.save(improvement);

      const uncoveredLines = report?.fileAt(improvement.target.path)?.uncoveredLines ?? null;
      let previous: PreviousAttempt | null = null;
      for (let attempt = 1; ; attempt++) {
        await this.enter(job, previous ? 'repairing' : 'generating');
        const generated = await this.generator.generate(
          this.generationRequest(improvement, sync.id, uncoveredLines, previous),
          signal,
        );
        let run: TestRun | null = null;
        try {
          const candidate = await this.candidate(sync.id, generated);
          improvement.recordCandidate(candidate);
          await this.improvements.save(improvement);

          await this.enter(job, 'validating');
          const validated = await this.validate(job.id, sync.id, candidate, environment, signal);
          run = validated.run;
          improvement.accept(
            {
              lockfile: validated.lockfile,
              files: run.files,
              tests: {
                total: run.testCount,
                failed: run.failedTests,
                failedSuites: run.failedSuites,
              },
              testFiles: run.testFiles,
            },
            this.acceptance,
            report?.files ?? [],
          );
          await this.improvements.save(improvement);
          break;
        } catch (error) {
          if (attempt >= MAX_ATTEMPTS || !(error instanceof RepairableRejectionError)) throw error;
          previous = {
            files: generated.files,
            feedback: this.feedback(error, improvement.target.path, generated, run, secrets),
          };
        }
      }
    } finally {
      await this.runner.release({ key: sync.id });
    }
  }

  private async validate(
    jobId: string,
    snapshotId: string,
    candidate: Candidate,
    environment: TestEnvironment,
    signal: AbortSignal,
  ): Promise<{ run: TestRun; lockfile: InstallResult['lockfile'] }> {
    const overlay = candidate.files.map(({ path, content }) => ({ path, content }));
    try {
      const sandbox = await this.runner.open(jobId, snapshotId, signal, overlay, {
        key: snapshotId,
      });
      try {
        const { lockfile } = await sandbox.install(signal);
        return { run: await sandbox.test(environment.values, signal), lockfile };
      } finally {
        await sandbox.close();
      }
    } catch (error) {
      if (signal.aborted || !(error instanceof DomainError)) throw error;
      if (error instanceof NoTestRunnerError) {
        throw new SetupFailedError(
          'no Jest setup runs the tests of the package that contains the target file',
        );
      }
      if (error instanceof DependencyInstallFailedError && candidate.setupFiles.length > 0) {
        throw new SetupFailedError(`installing the dependencies failed (${error.message})`);
      }
      throw new ValidationFailedError(error.message);
    }
  }

  private feedback(
    error: RepairableRejectionError,
    targetPath: string,
    generated: TestGenerationResult,
    run: TestRun | null,
    secrets: readonly string[],
  ): RepairFeedback {
    const target = run?.files.find((file) => file.path === targetPath)?.metrics.lines;
    const results = new Map(run?.testFiles.map((file) => [file.path, file]));
    return {
      problem: redact(error.message, secrets),
      targetLines: target ? { covered: target.covered, total: target.total } : null,
      files: run
        ? generated.files
            .filter(({ path }) => candidateFileKind(path) === 'test')
            .map(({ path }) => {
              const result = results.get(path);
              return {
                path,
                ran: !!result && result.tests > 0 && !result.suiteFailed,
                tests: result?.tests ?? 0,
                failed: result?.failed ?? 0,
                failures: (result?.failures ?? []).map((failure) => redact(failure, secrets)),
              };
            })
        : [],
    };
  }

  private async enter(job: Job, stage: JobStage): Promise<void> {
    job.enterStage(stage);
    await this.jobs.saveRunning(job);
  }

  private async runInline(
    repositoryId: string,
    type: JobType,
    runner: JobRunner,
    signal: AbortSignal,
  ): Promise<Job> {
    const job = await this.startInline(repositoryId, type);
    let thrown: unknown;
    try {
      await runner.execute(job, signal);
      return job;
    } catch (error) {
      thrown = error;
      throw error;
    } finally {
      if (!signal.aborted) await failUnfinishedJob(this.jobs, job, thrown, new Date());
    }
  }

  private async startInline(repositoryId: string, type: JobType): Promise<Job> {
    const queued = await this.jobs.claimQueued(repositoryId, type, new Date());
    if (queued) return queued;
    const job = Job.queue(repositoryId, type, new Date());
    job.start(new Date());
    try {
      await this.jobs.add(job);
      return job;
    } catch (error) {
      if (!(error instanceof JobAlreadyActiveError)) throw error;
      const claimed = await this.jobs.claimQueued(repositoryId, type, new Date());
      if (!claimed) throw error;
      return claimed;
    }
  }

  private async baseline(
    repositoryId: string,
    sync: Job,
    environment: TestEnvironment,
    signal: AbortSignal,
  ): Promise<MeasuredBaseline> {
    const commitSha = sync.result?.commitSha;
    if (!commitSha) throw new NotSyncedError(repositoryId);
    const scan: JobRunner = {
      execute: (inline, inlineSignal) =>
        this.inline.scan.execute(inline, inlineSignal, environment, {
          reuseFailing: true,
          keepInstall: true,
        }),
    };
    let unusable = false;
    try {
      await this.runInline(repositoryId, 'scan', scan, signal);
    } catch (error) {
      if (signal.aborted || !(error instanceof DomainError)) throw error;
      if (error instanceof NoTestRunnerError) {
        return { commitSha, report: null, testRunner: false };
      }
      if (!(error instanceof TestsNotRunError || error instanceof CoverageNotProducedError)) {
        throw new BaselineFailedError(error.message);
      }
      unusable = true;
    }
    const report = await this.reports.findByCommit(repositoryId, commitSha);
    if (report?.environmentFingerprint === baselineFingerprint(this.runner, environment)) {
      return { commitSha, report, testRunner: true };
    }
    if (unusable) return { commitSha, report: null, testRunner: true };
    throw new BaselineFailedError('no coverage report matches the synced commit and settings');
  }

  private async candidate(snapshotId: string, generated: TestGenerationResult): Promise<Candidate> {
    if (generated.files.length === 0) throw new NoTestsGeneratedError();
    if (generated.discardedChanges > 0) {
      throw new CandidateRejectedError(
        `the AI changed, created or deleted ${generated.discardedChanges} files that are not test files; only test files may change`,
      );
    }
    const files: CandidateFile[] = [];
    for (const file of generated.files) {
      if (!(await this.workspaces.hasFile(snapshotId, file.path))) {
        const created = CandidateFile.created(file.path, file.content);
        if (created.kind === 'config' && !(await this.hasManifestBeside(snapshotId, file.path))) {
          throw new CandidateRejectedError(
            `${file.path} must be placed next to an existing package.json`,
          );
        }
        files.push(created);
        continue;
      }
      const original = await this.workspaces.readText(
        snapshotId,
        file.path,
        this.candidateLimits.maxBytes,
      );
      if (original === undefined) {
        throw new CandidateRejectedError(`the original ${file.path} could not be read as text`);
      }
      files.push(CandidateFile.modified(file.path, file.content, original));
    }
    return Candidate.of(files, this.candidateLimits);
  }

  private hasManifestBeside(snapshotId: string, path: string): Promise<boolean> {
    const folder = path.split('/').slice(0, -1);
    return this.workspaces.hasFile(snapshotId, [...folder, 'package.json'].join('/'));
  }

  private generationRequest(
    improvement: Improvement,
    snapshotId: string,
    uncoveredLines: readonly LineRange[] | null,
    previous: PreviousAttempt | null,
  ): TestGenerationRequest {
    const baseline = improvement.baseline;
    if (!baseline) throw new BaselineFailedError('the baseline was not recorded');
    return {
      improvementId: improvement.id,
      repositoryId: improvement.repositoryId,
      snapshotId,
      commitSha: baseline.commitSha,
      targetFile: improvement.target.path,
      coverageThreshold: this.acceptance.coverageThreshold.value,
      baselineCoverage: baseline.target,
      baselineTests: baseline.tests,
      uncoveredLines,
      maxFiles: this.candidateLimits.maxFiles,
      previous,
    };
  }
}
