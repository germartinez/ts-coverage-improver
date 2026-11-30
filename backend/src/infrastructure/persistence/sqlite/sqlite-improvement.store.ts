import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { ImprovementStore } from '../../../application/improvement/improvement.store.js';
import { pullRequestTitle } from '../../../application/improvement/pull-request-text.js';
import {
  COVERAGE_METRICS,
  CoverageCount,
  type CoverageMetrics,
  FileCoverage,
} from '../../../domain/coverage/coverage.js';
import { Candidate, CandidateFile } from '../../../domain/improvement/candidate.js';
import { Improvement, type ImprovementBaseline } from '../../../domain/improvement/improvement.js';
import { ImprovementTarget } from '../../../domain/improvement/improvement-target.js';
import { PullRequest } from '../../../domain/improvement/pull-request.js';
import type { ImprovementValidation } from '../../../domain/improvement/validation.js';
import type { Job } from '../../../domain/job/job.js';
import { CommitSha } from '../../../domain/repository/commit-sha.js';
import type { SqliteHandle } from './database.js';
import { improvements } from './schema.js';
import { insertJob, updateRunningJob } from './sqlite-job.store.js';

type ImprovementRow = typeof improvements.$inferSelect;

const run = <T>(work: () => T): Promise<T> => new Promise<T>((resolve) => resolve(work()));

const count = z.tuple([z.number().int().nonnegative(), z.number().int().nonnegative()]);
const metrics = z.strictObject({
  statements: count,
  branches: count,
  functions: count,
  lines: count,
});
const baselineSchema = z.strictObject({
  commitSha: z.string(),
  target: metrics.nullable(),
  totals: metrics,
  tests: z.strictObject({
    total: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    failedSuites: z.number().int().nonnegative(),
  }),
  testRunner: z.boolean().default(true),
  files: z.array(z.strictObject({ path: z.string(), metrics })).default([]),
});

const candidateSchema = z.array(
  z.strictObject({
    path: z.string(),
    content: z.string(),
    change: z.enum(['created', 'modified']).default('created'),
  }),
);

const validationSchema = baselineSchema
  .omit({ commitSha: true, testRunner: true, files: true })
  .extend({
    lockfile: z.strictObject({ path: z.string(), content: z.string() }).nullable().default(null),
  });

const pullRequestSchema = z.strictObject({
  number: z.number(),
  url: z.string(),
  branch: z.string(),
  title: z.string().optional(),
});

export class SqliteImprovementStore implements ImprovementStore {
  constructor(private readonly sqlite: SqliteHandle) {}

  addWithJob(improvement: Improvement, job: Job): Promise<void> {
    const add = this.sqlite.connection.transaction(() => {
      insertJob(this.sqlite.db, job);
      this.sqlite.db
        .insert(improvements)
        .values({
          jobId: improvement.id,
          repositoryId: improvement.repositoryId,
          targetPath: improvement.target.path,
          baseline: serializeBaseline(improvement.baseline),
          candidate: serializeCandidate(improvement.candidate),
          validation: serializeValidation(improvement.validation),
          pullRequest: serializePullRequest(improvement.pullRequest),
          createdAt: improvement.createdAt,
        })
        .run();
    });
    return run(() => add());
  }

  save(improvement: Improvement): Promise<void> {
    return run(() => this.update(improvement));
  }

  saveWithRunningJob(improvement: Improvement, job: Job): Promise<boolean> {
    const save = this.sqlite.connection.transaction(() => {
      if (!updateRunningJob(this.sqlite.db, job)) return false;
      this.update(improvement);
      return true;
    });
    return run(() => save());
  }

  private update(improvement: Improvement): void {
    this.sqlite.db
      .update(improvements)
      .set({
        baseline: serializeBaseline(improvement.baseline),
        candidate: serializeCandidate(improvement.candidate),
        validation: serializeValidation(improvement.validation),
        pullRequest: serializePullRequest(improvement.pullRequest),
      })
      .where(eq(improvements.jobId, improvement.id))
      .run();
  }

  findById(id: string): Promise<Improvement | undefined> {
    return run(() => {
      const row = this.sqlite.db
        .select()
        .from(improvements)
        .where(eq(improvements.jobId, id))
        .get();
      return row && toImprovement(row);
    });
  }

  findByRepository(
    repositoryId: string,
    path: string | undefined,
    limit: number,
  ): Promise<Improvement[]> {
    return run(() =>
      this.sqlite.db
        .select()
        .from(improvements)
        .where(
          and(
            eq(improvements.repositoryId, repositoryId),
            path === undefined ? undefined : eq(improvements.targetPath, path),
          ),
        )
        .orderBy(desc(improvements.createdAt), desc(improvements.jobId))
        .limit(limit)
        .all()
        .map(toImprovement),
    );
  }
}

function pairs(value: CoverageMetrics) {
  return Object.fromEntries(
    COVERAGE_METRICS.map((metric) => [metric, [value[metric].covered, value[metric].total]]),
  );
}

function serializeBaseline(baseline: ImprovementBaseline | null): string | null {
  if (!baseline) return null;
  return JSON.stringify({
    commitSha: baseline.commitSha.value,
    target: baseline.target && pairs(baseline.target),
    totals: pairs(baseline.totals),
    tests: baseline.tests,
    testRunner: baseline.testRunner,
    files: baseline.files.map((file) => ({ path: file.path, metrics: pairs(file.metrics) })),
  });
}

function serializeCandidate(candidate: Candidate | null): string | null {
  if (!candidate) return null;
  return JSON.stringify(
    candidate.files.map(({ path, content, change }) => ({ path, content, change })),
  );
}

function serializeValidation(validation: ImprovementValidation | null): string | null {
  if (!validation) return null;
  return JSON.stringify({
    target: validation.target && pairs(validation.target),
    totals: pairs(validation.totals),
    tests: validation.tests,
    lockfile: validation.lockfile,
  });
}

function toValidation(serialized: string): ImprovementValidation {
  const parsed = validationSchema.parse(JSON.parse(serialized));
  return {
    target: parsed.target && toMetrics(parsed.target),
    totals: toMetrics(parsed.totals),
    tests: parsed.tests,
    lockfile: parsed.lockfile,
  };
}

function serializePullRequest(pullRequest: PullRequest | null): string | null {
  if (!pullRequest) return null;
  const { number, url, branch, title } = pullRequest;
  return JSON.stringify({ number, url, branch, title });
}

function toPullRequest(serialized: string, targetPath: string): PullRequest {
  const { number, url, branch, title } = pullRequestSchema.parse(JSON.parse(serialized));
  return PullRequest.of(number, url, branch, title ?? pullRequestTitle(targetPath));
}

function toCandidate(serialized: string): Candidate {
  const files = candidateSchema.parse(JSON.parse(serialized));
  return Candidate.restore(
    files.map((file) => CandidateFile.restore(file.path, file.content, file.change)),
  );
}

function toMetrics(value: z.infer<typeof metrics>): CoverageMetrics {
  return {
    statements: CoverageCount.of(...value.statements),
    branches: CoverageCount.of(...value.branches),
    functions: CoverageCount.of(...value.functions),
    lines: CoverageCount.of(...value.lines),
  };
}

function toImprovement(row: ImprovementRow): Improvement {
  const parsed = row.baseline === null ? null : baselineSchema.parse(JSON.parse(row.baseline));
  return Improvement.restore({
    id: row.jobId,
    repositoryId: row.repositoryId,
    target: ImprovementTarget.parse(row.targetPath),
    baseline: parsed && {
      commitSha: CommitSha.parse(parsed.commitSha),
      target: parsed.target && toMetrics(parsed.target),
      totals: toMetrics(parsed.totals),
      tests: parsed.tests,
      testRunner: parsed.testRunner,
      files: parsed.files.map((file) => FileCoverage.of(file.path, toMetrics(file.metrics))),
    },
    candidate: row.candidate === null ? null : toCandidate(row.candidate),
    validation: row.validation === null ? null : toValidation(row.validation),
    pullRequest: row.pullRequest === null ? null : toPullRequest(row.pullRequest, row.targetPath),
    createdAt: row.createdAt,
  });
}
