export interface RepositoryResponse {
  readonly id: string;
  readonly owner: string;
  readonly name: string;
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly createdAt: string;
}

export interface PageResponse<T> {
  readonly items: readonly T[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export type RepositoryPageResponse = PageResponse<RepositoryResponse>;

export interface FileCoverageResponse {
  readonly statements: number;
  readonly branches: number;
  readonly functions: number;
  readonly lines: number;
}

export interface CoveredTotal {
  readonly covered: number;
  readonly total: number;
}

export interface FileCountsResponse {
  readonly statements: CoveredTotal;
  readonly branches: CoveredTotal;
  readonly functions: CoveredTotal;
  readonly lines: CoveredTotal;
}

export interface RepositoryFileResponse {
  readonly path: string;
  readonly coverable: boolean;
  readonly coverage: FileCoverageResponse | null;
  readonly counts: FileCountsResponse | null;
  readonly needsImprovement: boolean | null;
}

export type RepositoryFileKind = 'all' | 'coverable' | 'measured';

export interface RepositoryFilesSummaryResponse {
  readonly files: number;
  readonly coverable: number;
  readonly measured: number;
}

export interface RepositoryFilesResponse extends PageResponse<RepositoryFileResponse> {
  readonly commitSha: string | null;
  readonly truncated: boolean;
  readonly summary: RepositoryFilesSummaryResponse;
}

export interface TestVariableResponse {
  readonly name: string;
  readonly updatedAt: string;
}

export interface TestVariableListResponse {
  readonly items: readonly TestVariableResponse[];
}

export type JobType = 'sync' | 'scan' | 'improve';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type JobStage =
  | 'resolving'
  | 'downloading'
  | 'installing'
  | 'testing'
  | 'syncing'
  | 'baselining'
  | 'generating'
  | 'validating'
  | 'repairing'
  | 'publishing';

export interface JobResultResponse {
  readonly commitSha: string;
  readonly fileCount: number;
  readonly byteCount: number;
}

export interface JobFailureResponse {
  readonly code: string;
  readonly message: string;
}

export interface JobResponse {
  readonly id: string;
  readonly repositoryId: string;
  readonly type: JobType;
  readonly target: string | null;
  readonly status: JobStatus;
  readonly stage: JobStage | null;
  readonly attempts: number;
  readonly result: JobResultResponse | null;
  readonly failure: JobFailureResponse | null;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface CoverageCountResponse {
  readonly covered: number;
  readonly total: number;
  readonly percentage: number;
}

export interface CoverageCountsResponse {
  readonly statements: CoverageCountResponse;
  readonly branches: CoverageCountResponse;
  readonly functions: CoverageCountResponse;
  readonly lines: CoverageCountResponse;
}

export interface ImprovementBaselineResponse {
  readonly commitSha: string;
  readonly target: CoverageCountsResponse | null;
  readonly totals: CoverageCountsResponse;
  readonly tests: {
    readonly total: number;
    readonly failed: number;
    readonly failedSuites: number;
  };
  readonly testRunner: boolean;
}

export interface CandidateFileResponse {
  readonly path: string;
  readonly bytes: number;
  readonly change: 'created' | 'modified';
}

export interface ImprovementCandidateResponse {
  readonly files: readonly CandidateFileResponse[];
}

export interface ImprovementValidationResponse {
  readonly target: CoverageCountsResponse | null;
  readonly totals: CoverageCountsResponse;
  readonly tests: {
    readonly total: number;
    readonly failed: number;
    readonly failedSuites: number;
  };
}

export interface PullRequestResponse {
  readonly number: number;
  readonly url: string;
  readonly branch: string;
  readonly title: string;
}

export interface ImprovementResponse {
  readonly id: string;
  readonly repositoryId: string;
  readonly path: string;
  readonly job: JobResponse;
  readonly baseline: ImprovementBaselineResponse | null;
  readonly candidate: ImprovementCandidateResponse | null;
  readonly validation: ImprovementValidationResponse | null;
  readonly pullRequest: PullRequestResponse | null;
  readonly createdAt: string;
}

export interface ImprovementListResponse {
  readonly items: readonly ImprovementResponse[];
}

export interface SettingsResponse {
  readonly coverageThreshold: number;
}

export interface DomainErrorResponse {
  readonly statusCode: number;
  readonly error: string;
  readonly code: string;
  readonly message: string;
  readonly details?: Readonly<Record<string, string>>;
}
