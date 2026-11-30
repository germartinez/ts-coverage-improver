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

  hasFile(jobId: string, path: string): Promise<boolean>;

  readText(jobId: string, path: string, maxBytes: number): Promise<string | undefined>;

  remove(jobId: string): Promise<void>;
}
