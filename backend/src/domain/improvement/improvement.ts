import {
  type CoverageMetrics,
  type CoverageReport,
  FileCoverage,
  type TestTotals,
  totalCoverage,
} from '../coverage/coverage.js';
import type { CommitSha } from '../repository/commit-sha.js';
import type { Candidate } from './candidate.js';
import { BaselineFailedError, ImprovementTransitionError } from './improvement.errors.js';

const NO_TESTS: TestTotals = { total: 0, failed: 0, failedSuites: 0 };
import type { ImprovementTarget } from './improvement-target.js';
import type { PullRequest } from './pull-request.js';
import {
  type AcceptancePolicy,
  assessValidation,
  type ImprovementValidation,
  type ValidationRun,
} from './validation.js';

export interface ImprovementBaseline {
  readonly commitSha: CommitSha;
  readonly target: CoverageMetrics | null;
  readonly totals: CoverageMetrics;
  readonly tests: TestTotals;
  readonly testRunner: boolean;
  readonly files: readonly FileCoverage[];
}

export interface ImprovementState {
  readonly id: string;
  readonly repositoryId: string;
  readonly target: ImprovementTarget;
  readonly baseline: ImprovementBaseline | null;
  readonly candidate: Candidate | null;
  readonly validation: ImprovementValidation | null;
  readonly pullRequest: PullRequest | null;
  readonly createdAt: Date;
}

export class Improvement {
  private constructor(private state: ImprovementState) {}

  static request(
    jobId: string,
    repositoryId: string,
    target: ImprovementTarget,
    now: Date,
  ): Improvement {
    return new Improvement({
      id: jobId,
      repositoryId,
      target,
      baseline: null,
      candidate: null,
      validation: null,
      pullRequest: null,
      createdAt: now,
    });
  }

  static restore(state: ImprovementState): Improvement {
    return new Improvement(state);
  }

  get id(): string {
    return this.state.id;
  }

  get repositoryId(): string {
    return this.state.repositoryId;
  }

  get target(): ImprovementTarget {
    return this.state.target;
  }

  get baseline(): ImprovementBaseline | null {
    return this.state.baseline;
  }

  get candidate(): Candidate | null {
    return this.state.candidate;
  }

  get validation(): ImprovementValidation | null {
    return this.state.validation;
  }

  get pullRequest(): PullRequest | null {
    return this.state.pullRequest;
  }

  get createdAt(): Date {
    return this.state.createdAt;
  }

  recordBaseline(report: CoverageReport): void {
    this.setBaseline({
      commitSha: report.commitSha,
      target: report.fileAt(this.state.target.path)?.metrics ?? null,
      totals: report.totals(),
      tests: report.tests,
      testRunner: true,
      files: report.files.map((file) => FileCoverage.of(file.path, file.metrics)),
    });
  }

  recordUnmeasuredBaseline(commitSha: CommitSha, testRunner: boolean): void {
    this.setBaseline({
      commitSha,
      target: null,
      totals: totalCoverage([]),
      tests: NO_TESTS,
      testRunner,
      files: [],
    });
  }

  private setBaseline(baseline: ImprovementBaseline): void {
    this.requireNoPullRequest();
    this.state = { ...this.state, baseline, candidate: null, validation: null };
  }

  recordCandidate(candidate: Candidate): void {
    this.requireNoPullRequest();
    if (!this.state.baseline) {
      throw new BaselineFailedError('the baseline must be recorded before tests are proposed');
    }
    this.state = { ...this.state, candidate, validation: null };
  }

  accept(run: ValidationRun, policy: AcceptancePolicy): void {
    this.requireNoPullRequest();
    const { baseline, candidate } = this.state;
    if (!baseline || !candidate) {
      throw new ImprovementTransitionError(
        this.id,
        'cannot be validated before its baseline and candidate are recorded',
      );
    }
    const validation = assessValidation(
      this.state.target.path,
      baseline,
      candidate.tests.map((file) => file.path),
      run,
      policy,
      baseline.files,
      candidate.files.some((file) => file.kind === 'manifest'),
    );
    this.state = { ...this.state, validation };
  }

  recordPullRequest(pullRequest: PullRequest): void {
    const recorded = this.state.pullRequest;
    if (recorded?.equals(pullRequest)) return;
    if (recorded) {
      throw new ImprovementTransitionError(this.id, `already has pull request #${recorded.number}`);
    }
    if (!this.state.validation) {
      throw new ImprovementTransitionError(
        this.id,
        'cannot have a pull request before its tests are accepted',
      );
    }
    this.state = { ...this.state, pullRequest };
  }

  private requireNoPullRequest(): void {
    const recorded = this.state.pullRequest;
    if (recorded) {
      throw new ImprovementTransitionError(
        this.id,
        `cannot change after pull request #${recorded.number} was opened`,
      );
    }
  }
}
