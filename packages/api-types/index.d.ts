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

export interface DomainErrorResponse {
  readonly statusCode: number;
  readonly error: string;
  readonly code: string;
  readonly message: string;
  readonly details?: Readonly<Record<string, string>>;
}
