import { and, asc, desc, eq, inArray, notExists } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import type { JobStore } from '../../../application/job/job.store.js';
import { Job } from '../../../domain/job/job.js';
import { CommitSha } from '../../../domain/repository/commit-sha.js';
import { JobAlreadyActiveError } from '../../../domain/job/job.errors.js';
import type { AppDatabase, SqliteHandle } from './database.js';
import { jobs } from './schema.js';
import { isUniqueViolation } from './sqlite-errors.js';

type JobRow = typeof jobs.$inferSelect;

const run = <T>(work: () => T): Promise<T> => new Promise<T>((resolve) => resolve(work()));

export class SqliteJobStore implements JobStore {
  constructor(private readonly sqlite: SqliteHandle) {}

  add(job: Job): Promise<void> {
    return run(() => insertJob(this.sqlite.db, job));
  }

  findById(id: string): Promise<Job | undefined> {
    return run(() => {
      const row = this.sqlite.db.select().from(jobs).where(eq(jobs.id, id)).get();
      return row && toJob(row);
    });
  }

  findIdsByRepository(repositoryId: string): Promise<string[]> {
    return run(() =>
      this.sqlite.db
        .select({ id: jobs.id })
        .from(jobs)
        .where(eq(jobs.repositoryId, repositoryId))
        .all()
        .map((row) => row.id),
    );
  }

  findFinished(repositoryId: string, type: Job['type']): Promise<Job[]> {
    return run(() =>
      this.sqlite.db
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.repositoryId, repositoryId),
            eq(jobs.type, type),
            inArray(jobs.status, ['completed', 'failed']),
          ),
        )
        .all()
        .map(toJob),
    );
  }

  findLatest(
    repositoryId: string,
    type: Job['type'],
    status?: Job['status'],
  ): Promise<Job | undefined> {
    return run(() => {
      const row = this.sqlite.db
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.repositoryId, repositoryId),
            eq(jobs.type, type),
            status && eq(jobs.status, status),
          ),
        )
        .orderBy(desc(jobs.createdAt), desc(jobs.id))
        .limit(1)
        .get();
      return row && toJob(row);
    });
  }

  claimNext(now: Date): Promise<Job | undefined> {
    const claim = this.sqlite.connection.transaction((): Job | undefined => {
      const running = alias(jobs, 'running');
      const busyRepository = this.sqlite.db
        .select({ id: running.id })
        .from(running)
        .where(and(eq(running.repositoryId, jobs.repositoryId), eq(running.status, 'running')));
      const row = this.sqlite.db
        .select()
        .from(jobs)
        .where(and(eq(jobs.status, 'queued'), notExists(busyRepository)))
        .orderBy(asc(jobs.createdAt), asc(jobs.id))
        .limit(1)
        .get();
      if (!row) return undefined;
      const job = toJob(row);
      job.start(now);
      const claimed = this.sqlite.db
        .update(jobs)
        .set(toChanges(job))
        .where(and(eq(jobs.id, job.id), eq(jobs.status, 'queued'), notExists(busyRepository)))
        .run().changes;
      return claimed > 0 ? job : undefined;
    });
    return run(() => claim.immediate());
  }

  claimQueued(repositoryId: string, type: Job['type'], now: Date): Promise<Job | undefined> {
    return run(() => {
      const row = this.sqlite.db
        .select()
        .from(jobs)
        .where(
          and(eq(jobs.repositoryId, repositoryId), eq(jobs.type, type), eq(jobs.status, 'queued')),
        )
        .orderBy(asc(jobs.createdAt), asc(jobs.id))
        .limit(1)
        .get();
      if (!row) return undefined;
      const job = toJob(row);
      job.start(now);
      const claimed = this.sqlite.db
        .update(jobs)
        .set(toChanges(job))
        .where(and(eq(jobs.id, job.id), eq(jobs.status, 'queued')))
        .run().changes;
      return claimed > 0 ? job : undefined;
    });
  }

  saveRunning(job: Job): Promise<boolean> {
    return run(() => updateRunningJob(this.sqlite.db, job));
  }

  recoverInterrupted(now: Date): Promise<number> {
    const recover = this.sqlite.connection.transaction((): number => {
      const interrupted = this.sqlite.db
        .select()
        .from(jobs)
        .where(eq(jobs.status, 'running'))
        .all()
        .map(toJob);
      for (const job of interrupted) {
        job.recoverAfterRestart(now);
        this.sqlite.db
          .update(jobs)
          .set(toChanges(job))
          .where(and(eq(jobs.id, job.id), eq(jobs.status, 'running')))
          .run();
      }
      return interrupted.length;
    });
    return run(() => recover());
  }
}

export function insertJob(db: AppDatabase, job: Job): void {
  try {
    db.insert(jobs)
      .values({
        id: job.id,
        repositoryId: job.repositoryId,
        type: job.type,
        target: job.target ?? '',
        createdAt: job.createdAt,
        ...toChanges(job),
      })
      .run();
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const existing = findActiveId(db, job);
    if (existing === undefined) throw error;
    throw new JobAlreadyActiveError(job.type, existing);
  }
}

function findActiveId(db: AppDatabase, job: Job): string | undefined {
  return db
    .select({ id: jobs.id })
    .from(jobs)
    .where(
      and(
        eq(jobs.repositoryId, job.repositoryId),
        eq(jobs.type, job.type),
        eq(jobs.target, job.target ?? ''),
        inArray(jobs.status, ['queued', 'running']),
      ),
    )
    .get()?.id;
}

function toJob(row: JobRow): Job {
  return Job.restore({
    id: row.id,
    repositoryId: row.repositoryId,
    type: row.type,
    target: row.target === '' ? null : row.target,
    status: row.status,
    stage: row.stage,
    attempts: row.attempts,
    result:
      row.commitSha !== null && row.fileCount !== null && row.byteCount !== null
        ? {
            commitSha: CommitSha.parse(row.commitSha),
            fileCount: row.fileCount,
            byteCount: row.byteCount,
          }
        : null,
    failure:
      row.failureCode !== null && row.failureMessage !== null
        ? { code: row.failureCode, message: row.failureMessage }
        : null,
    createdAt: row.createdAt,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
  });
}

function toChanges(job: Job) {
  return {
    status: job.status,
    stage: job.stage,
    attempts: job.attempts,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    commitSha: job.result?.commitSha.value ?? null,
    fileCount: job.result?.fileCount ?? null,
    byteCount: job.result?.byteCount ?? null,
    failureCode: job.failure?.code ?? null,
    failureMessage: job.failure?.message ?? null,
  };
}

export function updateRunningJob(db: AppDatabase, job: Job): boolean {
  return (
    db
      .update(jobs)
      .set(toChanges(job))
      .where(and(eq(jobs.id, job.id), eq(jobs.status, 'running'), eq(jobs.attempts, job.attempts)))
      .run().changes > 0
  );
}
