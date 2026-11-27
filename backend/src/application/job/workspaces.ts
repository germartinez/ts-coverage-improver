export const WORKSPACES = Symbol('Workspaces');

export interface WorkspaceContents {
  readonly fileCount: number;
  readonly byteCount: number;
}

export interface Workspaces {
  extract(
    jobId: string,
    archive: ReadableStream<Uint8Array>,
    signal: AbortSignal,
  ): Promise<WorkspaceContents>;

  move(fromJobId: string, toJobId: string): Promise<boolean>;

  remove(jobId: string): Promise<void>;
}
