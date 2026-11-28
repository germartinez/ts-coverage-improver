import { and, eq } from 'drizzle-orm';
import type { CoverageReportStore } from '../../../application/coverage/coverage-report.store.js';
import {
  CoverageCount,
  CoverageReport,
  FileCoverage,
  type LineRange,
} from '../../../domain/coverage/coverage.js';
import { CommitSha } from '../../../domain/repository/commit-sha.js';
import type { SqliteHandle } from './database.js';
import { coverageReports, fileCoverage } from './schema.js';

type ReportRow = typeof coverageReports.$inferSelect;

const INSERT_CHUNK = 500;

const run = <T>(work: () => T): Promise<T> => new Promise<T>((resolve) => resolve(work()));

export class SqliteCoverageReportStore implements CoverageReportStore {
  constructor(private readonly sqlite: SqliteHandle) {}

  save(report: CoverageReport): Promise<void> {
    const save = this.sqlite.connection.transaction(() => {
      this.sqlite.db
        .delete(coverageReports)
        .where(
          and(
            eq(coverageReports.repositoryId, report.repositoryId),
            eq(coverageReports.commitSha, report.commitSha.value),
          ),
        )
        .run();
      const id = crypto.randomUUID();
      this.sqlite.db
        .insert(coverageReports)
        .values({
          id,
          repositoryId: report.repositoryId,
          commitSha: report.commitSha.value,
          environmentFingerprint: report.environmentFingerprint,
          testCount: report.tests.total,
          failedTestCount: report.tests.failed,
          failedSuiteCount: report.tests.failedSuites,
          createdAt: report.createdAt,
        })
        .run();
      for (let start = 0; start < report.files.length; start += INSERT_CHUNK) {
        const rows = report.files.slice(start, start + INSERT_CHUNK).map((file) => ({
          reportId: id,
          path: file.path,
          statementsCovered: file.metrics.statements.covered,
          statementsTotal: file.metrics.statements.total,
          branchesCovered: file.metrics.branches.covered,
          branchesTotal: file.metrics.branches.total,
          functionsCovered: file.metrics.functions.covered,
          functionsTotal: file.metrics.functions.total,
          linesCovered: file.metrics.lines.covered,
          linesTotal: file.metrics.lines.total,
          uncoveredLines: file.uncoveredLines && toJson(file.uncoveredLines),
        }));
        this.sqlite.db.insert(fileCoverage).values(rows).run();
      }
    });
    return run(() => save());
  }

  findByCommit(repositoryId: string, commitSha: CommitSha): Promise<CoverageReport | undefined> {
    return run(() => {
      const row = this.sqlite.db
        .select()
        .from(coverageReports)
        .where(
          and(
            eq(coverageReports.repositoryId, repositoryId),
            eq(coverageReports.commitSha, commitSha.value),
          ),
        )
        .get();
      return row && this.toReport(row);
    });
  }

  private toReport(row: ReportRow): CoverageReport {
    const files = this.sqlite.db
      .select()
      .from(fileCoverage)
      .where(eq(fileCoverage.reportId, row.id))
      .all()
      .map((file) =>
        FileCoverage.of(
          file.path,
          {
            statements: CoverageCount.of(file.statementsCovered, file.statementsTotal),
            branches: CoverageCount.of(file.branchesCovered, file.branchesTotal),
            functions: CoverageCount.of(file.functionsCovered, file.functionsTotal),
            lines: CoverageCount.of(file.linesCovered, file.linesTotal),
          },
          file.uncoveredLines === null ? null : fromJson(file.uncoveredLines),
        ),
      );
    return CoverageReport.create(
      row.repositoryId,
      CommitSha.parse(row.commitSha),
      files,
      row.createdAt,
      row.environmentFingerprint,
      { total: row.testCount, failed: row.failedTestCount, failedSuites: row.failedSuiteCount },
    );
  }
}

function toJson(ranges: readonly LineRange[]): string {
  return JSON.stringify(ranges.map(({ start, end }) => [start, end]));
}

function fromJson(json: string): LineRange[] {
  return (JSON.parse(json) as [number, number][]).map(([start, end]) => ({ start, end }));
}
