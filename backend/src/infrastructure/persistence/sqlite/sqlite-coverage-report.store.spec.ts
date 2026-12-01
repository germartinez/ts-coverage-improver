import { CoverageCount, CoverageReport, FileCoverage } from '../../../domain/coverage/coverage.js';
import { CommitSha } from '../../../domain/repository/commit-sha.js';
import { Repository } from '../../../domain/repository/repository.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import { openSqlite, runMigrations, type SqliteHandle } from './database.js';
import { SqliteCoverageReportStore } from './sqlite-coverage-report.store.js';
import { SqliteRepositoryStore } from './sqlite-repository.store.js';

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));
const OLD = CommitSha.parse('1'.repeat(40));
const NEW = CommitSha.parse('2'.repeat(40));

const file = (path: string, lines: number) =>
  FileCoverage.of(path, {
    statements: CoverageCount.of(Math.round(lines * 10), 1000),
    branches: CoverageCount.of(100, 200),
    functions: CoverageCount.of(200, 200),
    lines: CoverageCount.of(Math.round(lines * 10), 1000),
  });

describe('SqliteCoverageReportStore', () => {
  let sqlite: SqliteHandle;
  let reports: SqliteCoverageReportStore;
  let repositories: SqliteRepositoryStore;
  let repository: Repository;

  beforeEach(async () => {
    sqlite = openSqlite(':memory:');
    runMigrations(sqlite);
    reports = new SqliteCoverageReportStore(sqlite);
    repositories = new SqliteRepositoryStore(sqlite);
    repository = Repository.register(crypto.randomUUID(), RepositoryName.parse('owner/a'), at(0));
    await repositories.add(repository);
  });

  afterEach(() => sqlite.close());

  it('round-trips a report with its files', async () => {
    await reports.save(
      CoverageReport.create(
        repository.id,
        OLD,
        [file('src/b.ts', 12.5), file('src/a.ts', 90)],
        at(1),
        'env-1',
        { total: 1, failed: 0, failedSuites: 0 },
      ),
    );

    const loaded = await reports.findByCommit(repository.id, OLD);

    expect(loaded?.commitSha.equals(OLD)).toBe(true);
    expect(loaded?.createdAt).toEqual(at(1));
    expect(
      loaded?.files.map((f) => [
        f.path,
        f.metrics.lines.percentage.value,
        f.metrics.branches.percentage.value,
      ]),
    ).toEqual([
      ['src/a.ts', 90, 50],
      ['src/b.ts', 12.5, 50],
    ]);
  });

  it('round-trips uncovered line ranges, and keeps unknown ones unknown', async () => {
    const base = file('src/a.ts', 50);
    await reports.save(
      CoverageReport.create(
        repository.id,
        OLD,
        [
          FileCoverage.of('src/a.ts', base.metrics, [
            { start: 3, end: 4 },
            { start: 9, end: 9 },
          ]),
          FileCoverage.of('src/b.ts', base.metrics, []),
          FileCoverage.of('src/c.ts', base.metrics, null),
        ],
        at(1),
        'env-1',
        { total: 1, failed: 0, failedSuites: 0 },
      ),
    );

    const loaded = await reports.findByCommit(repository.id, OLD);

    expect(loaded?.files.map((f) => [f.path, f.uncoveredLines])).toEqual([
      [
        'src/a.ts',
        [
          { start: 3, end: 4 },
          { start: 9, end: 9 },
        ],
      ],
      ['src/b.ts', []],
      ['src/c.ts', null],
    ]);
  });

  it('keeps one report per commit and replaces a rescan of the same commit', async () => {
    await reports.save(
      CoverageReport.create(repository.id, OLD, [file('src/a.ts', 10)], at(1), 'env-1', {
        total: 1,
        failed: 0,
        failedSuites: 0,
      }),
    );
    await reports.save(
      CoverageReport.create(repository.id, NEW, [file('src/a.ts', 20)], at(2), 'env-1', {
        total: 1,
        failed: 0,
        failedSuites: 0,
      }),
    );
    await reports.save(
      CoverageReport.create(repository.id, NEW, [file('src/a.ts', 30)], at(3), 'env-1', {
        total: 1,
        failed: 0,
        failedSuites: 0,
      }),
    );

    const older = await reports.findByCommit(repository.id, OLD);
    const newer = await reports.findByCommit(repository.id, NEW);

    expect(older?.fileAt('src/a.ts')?.metrics.lines.percentage.value).toBe(10);
    expect(newer?.fileAt('src/a.ts')?.metrics.lines.percentage.value).toBe(30);
    expect(sqlite.connection.prepare('select count(*) as n from coverage_reports').get()).toEqual({
      n: 2,
    });
  });

  it('removes reports with their repository', async () => {
    await reports.save(
      CoverageReport.create(repository.id, OLD, [file('src/a.ts', 10)], at(1), 'env-1', {
        total: 1,
        failed: 0,
        failedSuites: 0,
      }),
    );

    await repositories.remove(repository.id);

    expect(await reports.findByCommit(repository.id, OLD)).toBeUndefined();
    expect(sqlite.connection.prepare('select count(*) as n from file_coverage').get()).toEqual({
      n: 0,
    });
  });
});
