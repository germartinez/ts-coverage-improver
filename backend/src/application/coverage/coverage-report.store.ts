import type { CoverageReport } from '../../domain/coverage/coverage.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';

export const COVERAGE_REPORT_STORE = Symbol('CoverageReportStore');

export interface CoverageReportStore {
  save(report: CoverageReport): Promise<void>;

  findByCommit(repositoryId: string, commitSha: CommitSha): Promise<CoverageReport | undefined>;
}
