import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { extract, type ReadEntry } from 'tar';
import type { WorkspaceContents, Workspaces } from '../../application/workspace/workspaces.js';
import { ArchiveRejectedError, ArchiveUnreadableError } from '../../domain/job/job.errors.js';

export interface ExtractionLimits {
  readonly archiveBytes: number;
  readonly extractedBytes: number;
  readonly files: number;
}

export const DEFAULT_EXTRACTION_LIMITS: ExtractionLimits = {
  archiveBytes: 200 * 1024 * 1024,
  extractedBytes: 1024 * 1024 * 1024,
  files: 50_000,
};

const EXTRACTED_TYPES = new Set(['File', 'OldFile', 'ContiguousFile']);
const JOB_ID = /^[0-9a-f-]{36}$/;

export class FileSystemWorkspaces implements Workspaces {
  constructor(
    private readonly root: string,
    private readonly limits: ExtractionLimits = DEFAULT_EXTRACTION_LIMITS,
  ) {}

  async extract(
    jobId: string,
    archive: ReadableStream<Uint8Array>,
    signal: AbortSignal,
  ): Promise<WorkspaceContents> {
    const target = path.join(this.directory(jobId), 'repo');
    await this.remove(jobId);
    await fs.mkdir(target, { recursive: true });

    const { limits } = this;
    const stop = new AbortController();
    let rejection: string | undefined;
    const reject = (reason: string) => {
      rejection ??= reason;
      stop.abort();
    };

    let archiveBytes = 0;
    const archiveLimit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        archiveBytes += chunk.length;
        if (archiveBytes > limits.archiveBytes)
          reject(`it is larger than ${limits.archiveBytes} bytes`);
        done(null, chunk);
      },
    });

    let fileCount = 0;
    let byteCount = 0;
    const unpack = extract({
      cwd: target,
      strip: 1,
      preserveOwner: false,
      noMtime: true,
      onwarn: (code, message) => {
        if (code !== 'TAR_ENTRY_INFO') reject(`it has an invalid entry (${message})`);
      },
      filter: (_path, entry) => {
        const { type, size } = entry as ReadEntry;
        if (type === 'Directory') return true;
        if (!EXTRACTED_TYPES.has(type)) return false;
        fileCount += 1;
        byteCount += size;
        if (fileCount > limits.files) reject(`it has more than ${limits.files} files`);
        if (byteCount > limits.extractedBytes)
          reject(`it expands to more than ${limits.extractedBytes} bytes`);
        return rejection === undefined;
      },
    });

    try {
      await pipeline(Readable.fromWeb(archive), archiveLimit, unpack, {
        signal: AbortSignal.any([signal, stop.signal]),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      if (rejection === undefined && isTarError(error))
        throw new ArchiveUnreadableError(error.message);
      if (rejection === undefined) throw error;
    }
    if (rejection !== undefined) throw new ArchiveRejectedError(rejection);
    if (fileCount === 0) throw new ArchiveRejectedError('it contains no files');
    return { fileCount, byteCount };
  }

  async move(fromJobId: string, toJobId: string): Promise<boolean> {
    const source = this.directory(fromJobId);
    const target = this.directory(toJobId);
    await this.remove(toJobId);
    try {
      await fs.rename(source, target);
      return true;
    } catch (error) {
      if (isNotFound(error)) return false;
      throw error;
    }
  }

  async hasFile(jobId: string, file: string): Promise<boolean> {
    const segments = file.split('/');
    if (file.startsWith('/') || segments.some((part) => part === '' || part === '..')) return false;
    try {
      return (await fs.lstat(path.join(this.directory(jobId), 'repo', ...segments))).isFile();
    } catch {
      return false;
    }
  }

  async readText(jobId: string, file: string, maxBytes: number): Promise<string | undefined> {
    if (!(await this.hasFile(jobId, file))) return undefined;
    const target = path.join(this.directory(jobId), 'repo', ...file.split('/'));
    const handle = await fs.open(target, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > maxBytes) return undefined;
      return new TextDecoder('utf-8', { fatal: true }).decode(await handle.readFile());
    } catch {
      return undefined;
    } finally {
      await handle.close();
    }
  }

  async remove(jobId: string): Promise<void> {
    await fs.rm(this.directory(jobId), { recursive: true, force: true });
  }

  private directory(jobId: string): string {
    if (!JOB_ID.test(jobId)) throw new Error('Invalid job id for a workspace');
    return path.join(this.root, jobId);
  }
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

function isTarError(error: unknown): error is Error {
  return error instanceof Error && 'tarCode' in error;
}
