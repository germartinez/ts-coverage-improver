export interface RepositoryResponse {
  readonly id: string;
  readonly owner: string;
  readonly name: string;
  readonly fullName: string;
  readonly htmlUrl: string;
  readonly createdAt: string;
}

export interface RepositoryPageResponse {
  readonly items: readonly RepositoryResponse[];
  readonly total: number;
  readonly limit: number;
  readonly offset: number;
}

export interface RepositoryFileResponse {
  readonly path: string;
  readonly coverable: boolean;
}

export interface RepositoryFilesResponse {
  readonly files: readonly RepositoryFileResponse[];
  readonly truncated: boolean;
}

export type JobType = 'sync' | 'scan';
export type JobStatus = 'queued' | 'running' | 'completed' | 'failed';
export type JobStage = 'resolving' | 'downloading' | 'installing' | 'testing';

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
  readonly status: JobStatus;
  readonly stage: JobStage | null;
  readonly attempts: number;
  readonly result: JobResultResponse | null;
  readonly failure: JobFailureResponse | null;
  readonly createdAt: string;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
}

export interface TestVariableResponse {
  readonly name: string;
  readonly updatedAt: string;
}

export interface TestVariableListResponse {
  readonly items: readonly TestVariableResponse[];
}

export interface DomainErrorResponse {
  readonly statusCode: number;
  readonly error: string;
  readonly code: string;
  readonly message: string;
  readonly details?: Readonly<Record<string, string>>;
}
