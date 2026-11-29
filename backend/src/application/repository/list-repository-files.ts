import { isCoverable } from '../../domain/coverage/coverable.js';
import {
  type CoverageMetrics,
  type CoveragePercentages,
  type CoverageReport,
  percentagesOf,
  UNTESTED_COVERAGE,
} from '../../domain/coverage/coverage.js';
import type { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';
import { RepositoryNotFoundError } from '../../domain/repository/repository.errors.js';
import type { CommitSha } from '../../domain/repository/commit-sha.js';
import type { CoverageReportStore } from '../coverage/coverage-report.store.js';
import type { JobStore } from '../job/job.store.js';
import type { RepositoryFile, RepositoryFilesSource } from './repository-files.source.js';
import type { Page, PageRequest, RepositoryStore } from './repository.store.js';

export interface ListedFile {
  readonly path: string;
  readonly coverable: boolean;
  readonly coverage: CoveragePercentages | null;
  readonly counts: CoverageMetrics | null;
  readonly needsImprovement: boolean | null;
}

export type FileKind = 'all' | 'coverable' | 'measured';

export interface FileSummary {
  readonly files: number;
  readonly coverable: number;
  readonly measured: number;
}

export interface FileListing extends Page<ListedFile> {
  readonly commitSha: CommitSha | null;
  readonly truncated: boolean;
  readonly summary: FileSummary;
}

export interface FileListingRequest extends PageRequest {
  readonly search?: string;
  readonly path?: string;
  readonly show?: FileKind;
}

export class ListRepositoryFilesUseCase {
  constructor(
    private readonly store: RepositoryStore,
    private readonly jobs: JobStore,
    private readonly source: RepositoryFilesSource,
    private readonly reports: CoverageReportStore,
    private readonly policy: CoveragePolicy,
  ) {}

  async execute(id: string, request: FileListingRequest): Promise<FileListing> {
    const repository = await this.store.findById(id);
    if (!repository) throw new RepositoryNotFoundError(id);
    const synced = await this.jobs.findLatest(id, 'sync', 'completed');
    const commitSha = synced?.result?.commitSha ?? null;
    const [{ files, truncated }, report] = await Promise.all([
      this.source.listFiles(repository.name, commitSha ?? undefined),
      commitSha ? this.reports.findByCommit(id, commitSha) : undefined,
    ]);
    const listed = filtered(files, request).map(({ path }) => this.listed(path, report));
    const summary = {
      files: listed.length,
      coverable: listed.filter((file) => file.coverable).length,
      measured: listed.filter((file) => file.coverage !== null).length,
    };
    const shown = listed.filter(ofKind(request.show ?? 'all'));
    return {
      commitSha,
      items: shown.slice(request.offset, request.offset + request.limit),
      total: shown.length,
      truncated,
      summary,
    };
  }

  private listed(path: string, report: CoverageReport | undefined): ListedFile {
    const coverable = isCoverable(path);
    if (report && !report.testsRan && coverable) {
      return {
        path,
        coverable,
        coverage: UNTESTED_COVERAGE,
        counts: null,
        needsImprovement: this.policy.untestedNeedsImprovement(),
      };
    }
    const covered = report?.fileAt(path);
    return {
      path,
      coverable,
      coverage: covered ? percentagesOf(covered.metrics) : null,
      counts: covered?.metrics ?? null,
      needsImprovement: covered ? this.policy.needsImprovement(covered) : null,
    };
  }
}

function filtered(
  files: readonly RepositoryFile[],
  { search, path }: FileListingRequest,
): readonly RepositoryFile[] {
  if (path !== undefined) return files.filter((file) => file.path === path);
  const needle = search?.toLowerCase();
  if (!needle) return files;
  return files.filter((file) => file.path.toLowerCase().includes(needle));
}

function ofKind(kind: FileKind): (file: ListedFile) => boolean {
  switch (kind) {
    case 'all':
      return () => true;
    case 'coverable':
      return (file) => file.coverable;
    case 'measured':
      return (file) => file.coverage !== null;
  }
}
