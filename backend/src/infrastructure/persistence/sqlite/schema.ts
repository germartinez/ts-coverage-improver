import { sql } from 'drizzle-orm';
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { JOB_STAGES, JOB_STATUSES, JOB_TYPES } from '../../../domain/job/job.js';

export const repositories = sqliteTable(
  'repositories',
  {
    id: text('id').primaryKey(),
    owner: text('owner').notNull(),
    name: text('name').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    uniqueIndex('repositories_owner_name_unique').on(sql`lower(${t.owner})`, sql`lower(${t.name})`),
  ],
);

export const jobs = sqliteTable(
  'jobs',
  {
    id: text('id').primaryKey(),
    repositoryId: text('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    type: text('type', { enum: JOB_TYPES }).notNull(),
    target: text('target').notNull().default(''),
    status: text('status', { enum: JOB_STATUSES }).notNull(),
    stage: text('stage', { enum: JOB_STAGES }),
    attempts: integer('attempts').notNull(),
    commitSha: text('commit_sha'),
    fileCount: integer('file_count'),
    byteCount: integer('byte_count'),
    failureCode: text('failure_code'),
    failureMessage: text('failure_message'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    startedAt: integer('started_at', { mode: 'timestamp_ms' }),
    finishedAt: integer('finished_at', { mode: 'timestamp_ms' }),
  },
  (t) => [
    uniqueIndex('jobs_one_active_per_target')
      .on(t.repositoryId, t.type, t.target)
      .where(sql`status in ('queued', 'running')`),
    index('jobs_status_created_at').on(t.status, t.createdAt),
  ],
);

export const coverageReports = sqliteTable(
  'coverage_reports',
  {
    id: text('id').primaryKey(),
    repositoryId: text('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    commitSha: text('commit_sha').notNull(),
    environmentFingerprint: text('environment_fingerprint').notNull(),
    testCount: integer('test_count').notNull(),
    failedTestCount: integer('failed_test_count').notNull(),
    failedSuiteCount: integer('failed_suite_count').notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [
    uniqueIndex('coverage_reports_repository_commit').on(t.repositoryId, t.commitSha),
    index('coverage_reports_repository_created_at').on(t.repositoryId, t.createdAt),
  ],
);

export const fileCoverage = sqliteTable(
  'file_coverage',
  {
    reportId: text('report_id')
      .notNull()
      .references(() => coverageReports.id, { onDelete: 'cascade' }),
    path: text('path').notNull(),
    statementsCovered: integer('statements_covered').notNull(),
    statementsTotal: integer('statements_total').notNull(),
    branchesCovered: integer('branches_covered').notNull(),
    branchesTotal: integer('branches_total').notNull(),
    functionsCovered: integer('functions_covered').notNull(),
    functionsTotal: integer('functions_total').notNull(),
    linesCovered: integer('lines_covered').notNull(),
    linesTotal: integer('lines_total').notNull(),
    uncoveredLines: text('uncovered_lines'),
  },
  (t) => [primaryKey({ columns: [t.reportId, t.path] })],
);

export const testVariables = sqliteTable(
  'test_variables',
  {
    repositoryId: text('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    encryptedValue: text('encrypted_value').notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.repositoryId, t.name] })],
);

export const improvements = sqliteTable(
  'improvements',
  {
    jobId: text('job_id')
      .primaryKey()
      .references(() => jobs.id, { onDelete: 'cascade' }),
    repositoryId: text('repository_id')
      .notNull()
      .references(() => repositories.id, { onDelete: 'cascade' }),
    targetPath: text('target_path').notNull(),
    baseline: text('baseline'),
    candidate: text('candidate'),
    validation: text('validation'),
    pullRequest: text('pull_request'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('improvements_repository_created_at').on(t.repositoryId, t.createdAt)],
);
