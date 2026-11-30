import { NotSyncedError } from '../../domain/coverage/coverage.errors.js';
import type { TestRun } from '../coverage/coverage-runner.js';
import {
  ImprovementNotFoundError,
  RepairableRejectionError,
  TargetNotInSnapshotError,
} from '../../domain/improvement/improvement.errors.js';
import type { Improvement } from '../../domain/improvement/improvement.js';
import type { AcceptancePolicy } from '../../domain/improvement/validation.js';
import { type Job, type JobStage, toJobFailure } from '../../domain/job/job.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { InlineJobs } from '../job/inline-jobs.js';
import type { JobRunner } from '../job/job-runner.js';
import type { JobStore } from '../job/job.store.js';
import { redactError } from '../shared/redact.js';
import type { Workspaces } from '../workspace/workspaces.js';
import type { RepositoryStore } from '../repository/repository.store.js';
import type { TestVariableStore } from '../repository/test-variable.store.js';
import type { BaselineMeasurement } from './baseline-measurement.js';
import type { CandidateBuilder } from './candidate-builder.js';
import type { CandidateValidator } from './candidate-validator.js';
import { generationRequest } from './generation-request.js';
import type { ImprovementStore } from './improvement.store.js';
import type { PullRequestPublishing } from './pull-request-publishing.js';
import { repairFeedback } from './repair-feedback.js';
import type { PreviousAttempt, TestGenerator } from './test-generator.js';

export type { InlineScanRunner } from './baseline-measurement.js';

const MAX_ATTEMPTS = 2;

export interface ImprovementSteps {
  readonly inline: InlineJobs;
  readonly sync: JobRunner;
  readonly baseline: BaselineMeasurement;
  readonly generator: TestGenerator;
  readonly candidates: CandidateBuilder;
  readonly validator: CandidateValidator;
  readonly publishing: PullRequestPublishing;
}

export interface ImprovementPolicy {
  readonly acceptance: AcceptancePolicy;
  readonly maxFiles: number;
}

export class RunImprovementUseCase implements JobRunner {
  constructor(
    private readonly repositories: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly improvements: ImprovementStore,
    private readonly workspaces: Workspaces,
    private readonly variables: TestVariableStore,
    private readonly steps: ImprovementSteps,
    private readonly policy: ImprovementPolicy,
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
      await this.enter(job, 'publishing');
      await this.steps.publishing.publish(improvement, repository.name, signal);

      job.complete(null, new Date());
      await this.improvements.saveWithRunningJob(improvement, job);
    } catch (error) {
      redactError(error, secrets);
      if (!signal.aborted && job.status === 'running') {
        job.fail(toJobFailure(error), new Date());
        await this.jobs.saveRunning(job);
      }
      throw error;
    }
  }

  private async improve(
    job: Job,
    improvement: Improvement,
    signal: AbortSignal,
    onSecrets: (values: readonly string[]) => void,
  ): Promise<void> {
    const { inline, baseline, generator, candidates, validator } = this.steps;
    await this.enter(job, 'syncing');
    const sync = await inline.run(job.repositoryId, 'sync', this.steps.sync, signal);
    if (!sync.result) throw new NotSyncedError(job.repositoryId);
    try {
      if (!(await this.workspaces.hasFile(sync.id, improvement.target.path))) {
        throw new TargetNotInSnapshotError(improvement.target.path);
      }

      await this.enter(job, 'baselining');
      const environment = await this.variables.environment(job.repositoryId);
      const secrets = Object.values(environment.values);
      onSecrets(secrets);
      const measured = await baseline.measure(job.repositoryId, sync, environment, signal);
      const report = measured.report;
      if (report) improvement.recordBaseline(report);
      else improvement.recordUnmeasuredBaseline(measured.commitSha, measured.testRunner);
      await this.improvements.save(improvement);

      const uncoveredLines = report?.fileAt(improvement.target.path)?.uncoveredLines ?? null;
      const limits = {
        coverageThreshold: this.policy.acceptance.coverageThreshold.value,
        maxFiles: this.policy.maxFiles,
      };
      let previous: PreviousAttempt | null = null;
      for (let attempt = 1; ; attempt++) {
        await this.enter(job, previous ? 'repairing' : 'generating');
        const generated = await generator.generate(
          generationRequest(improvement, sync.id, uncoveredLines, previous, limits),
          signal,
        );
        let run: TestRun | null = null;
        try {
          const candidate = await candidates.build(sync.id, generated);
          improvement.recordCandidate(candidate);
          await this.improvements.save(improvement);

          await this.enter(job, 'validating');
          const validated = await validator.validate(
            job.id,
            sync.id,
            candidate,
            environment,
            signal,
          );
          run = validated.run;
          improvement.accept(validated.result, this.policy.acceptance);
          await this.improvements.save(improvement);
          break;
        } catch (error) {
          if (attempt >= MAX_ATTEMPTS || !(error instanceof RepairableRejectionError)) throw error;
          previous = {
            files: generated.files,
            feedback: repairFeedback(error, improvement.target.path, generated, run, secrets),
          };
        }
      }
    } finally {
      await validator.release(sync.id);
    }
  }

  private async enter(job: Job, stage: JobStage): Promise<void> {
    job.enterStage(stage);
    await this.jobs.saveRunning(job);
  }
}
