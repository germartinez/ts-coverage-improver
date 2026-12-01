import { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';
import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  Percentage,
} from '../../domain/coverage/coverage.js';
import { Job } from '../../domain/job/job.js';
import { CommitSha } from '../../domain/repository/commit-sha.js';
import { Repository } from '../../domain/repository/repository.js';
import { RepositoryName } from '../../domain/repository/repository-name.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { JobStore } from '../job/job.store.js';
import { ListRepositoryFilesUseCase } from './list-repository-files.js';
import type { RepositoryFilesSource } from './repository-files.source.js';
import type { RepositoryStore } from './repository.store.js';

const SHA = CommitSha.parse('d'.repeat(40));
const ALL = { limit: 100, offset: 0 };
const repository = Repository.register(
  crypto.randomUUID(),
  RepositoryName.parse('acme/lib'),
  new Date(),
);

const lines = (path: string, value: number) =>
  FileCoverage.of(path, {
    statements: CoverageCount.of(Math.round(value * 10), 1000),
    branches: CoverageCount.of(Math.round(value * 10), 1000),
    functions: CoverageCount.of(Math.round(value * 10), 1000),
    lines: CoverageCount.of(Math.round(value * 10), 1000),
  });

function setup(synced: boolean, testCount = 1) {
  const sync = synced
    ? Job.restore({
        id: 'sync-1',
        repositoryId: repository.id,
        type: 'sync',
        target: null,
        status: 'completed',
        stage: null,
        attempts: 1,
        result: { commitSha: SHA, fileCount: 3, byteCount: 30 },
        failure: null,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null,
      })
    : undefined;
  const source = {
    listFiles: vi.fn<RepositoryFilesSource['listFiles']>().mockResolvedValue({
      files: [{ path: 'src/a.ts' }, { path: 'src/b.ts' }, { path: 'README.md' }],
      truncated: false,
    }),
  };
  const reports = {
    save: vi.fn<CoverageReportStore['save']>(),
    findByCommit: vi.fn<CoverageReportStore['findByCommit']>().mockResolvedValue(
      CoverageReport.create(repository.id, SHA, [lines('src/a.ts', 50)], new Date(), 'env-1', {
        total: testCount,
        failed: 0,
        failedSuites: testCount === 0 ? 1 : 0,
      }),
    ),
  };
  const useCase = new ListRepositoryFilesUseCase(
    { findById: vi.fn().mockResolvedValue(repository) } as unknown as RepositoryStore,
    { findLatest: vi.fn().mockResolvedValue(sync) } as unknown as JobStore,
    source,
    reports,
    new CoveragePolicy(Percentage.of(80)),
  );
  return { source, reports, useCase };
}

describe('ListRepositoryFilesUseCase', () => {
  it('lists the synced commit with that commit’s coverage', async () => {
    const { source, reports, useCase } = setup(true);

    const listing = await useCase.execute(repository.id, ALL);

    expect(source.listFiles).toHaveBeenCalledWith(repository.name, SHA);
    expect(reports.findByCommit).toHaveBeenCalledWith(repository.id, SHA);
    expect(listing.commitSha).toBe(SHA);
    expect(listing.items.map((file) => [file.path, file.coverage?.lines.value ?? null])).toEqual([
      ['src/a.ts', 50],
      ['src/b.ts', null],
      ['README.md', null],
    ]);
    expect(listing.items[0]?.needsImprovement).toBe(true);
    expect([
      listing.items[0]?.counts?.lines.covered,
      listing.items[0]?.counts?.lines.total,
    ]).toEqual([500, 1000]);
    expect(listing.items[1]?.counts).toBeNull();
  });

  it('lists every source file at 0 % when no test ran', async () => {
    const { useCase } = setup(true, 0);

    const listing = await useCase.execute(repository.id, ALL);

    expect(
      listing.items.map((file) => [
        file.path,
        file.coverage && Object.values(file.coverage).map((percentage) => percentage.value),
        file.needsImprovement,
      ]),
    ).toEqual([
      ['src/a.ts', [0, 0, 0, 0], true],
      ['src/b.ts', [0, 0, 0, 0], true],
      ['README.md', null, null],
    ]);
    expect(listing.items.map((file) => file.counts)).toEqual([null, null, null]);
  });

  it('lists the default branch without coverage before the first sync', async () => {
    const { source, reports, useCase } = setup(false);

    const listing = await useCase.execute(repository.id, ALL);

    expect(source.listFiles).toHaveBeenCalledWith(repository.name, undefined);
    expect(reports.findByCommit).not.toHaveBeenCalled();
    expect(listing.commitSha).toBeNull();
    expect(listing.items.every((file) => file.coverage === null)).toBe(true);
  });

  it('pages the files and counts every match', async () => {
    const { useCase } = setup(true);

    const listing = await useCase.execute(repository.id, { limit: 2, offset: 1 });

    expect(listing.items.map((file) => file.path)).toEqual(['src/b.ts', 'README.md']);
    expect(listing.total).toBe(3);
    expect(listing.items[0]?.coverage).toBeNull();
  });

  it('returns an empty page past the end', async () => {
    const { useCase } = setup(true);

    const listing = await useCase.execute(repository.id, { limit: 2, offset: 4 });

    expect(listing.items).toEqual([]);
    expect(listing.total).toBe(3);
  });

  it('filters by a case-insensitive part of the path before paging', async () => {
    const { useCase } = setup(true);

    const listing = await useCase.execute(repository.id, { limit: 1, offset: 1, search: 'SRC/' });

    expect(listing.items.map((file) => file.path)).toEqual(['src/b.ts']);
    expect(listing.total).toBe(2);
  });

  it('finds one file by its exact path', async () => {
    const { useCase } = setup(true);

    const found = await useCase.execute(repository.id, { ...ALL, path: 'src/a.ts' });
    const missing = await useCase.execute(repository.id, { ...ALL, path: 'src/a' });

    expect(found.items.map((file) => [file.path, file.coverage?.lines.value])).toEqual([
      ['src/a.ts', 50],
    ]);
    expect(found.total).toBe(1);
    expect(missing.items).toEqual([]);
  });

  it('counts every kind of file and shows only the kind asked for', async () => {
    const { useCase } = setup(true);

    const measured = await useCase.execute(repository.id, { ...ALL, show: 'measured' });
    const coverable = await useCase.execute(repository.id, { ...ALL, show: 'coverable' });

    expect(measured.items.map((file) => file.path)).toEqual(['src/a.ts']);
    expect(measured.total).toBe(1);
    expect(coverable.items.map((file) => file.path)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(measured.summary).toEqual({ files: 3, coverable: 2, measured: 1 });
  });

  it('counts after the search and pages after the kind filter', async () => {
    const { useCase } = setup(true, 0);

    const listing = await useCase.execute(repository.id, {
      limit: 1,
      offset: 1,
      search: 'src/',
      show: 'measured',
    });

    expect(listing.items.map((file) => file.path)).toEqual(['src/b.ts']);
    expect(listing.total).toBe(2);
    expect(listing.summary).toEqual({ files: 2, coverable: 2, measured: 2 });
  });
});
