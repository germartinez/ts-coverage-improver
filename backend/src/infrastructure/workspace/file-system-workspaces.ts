import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { extract, type ReadEntry } from 'tar';
import type { WorkspaceContents, Workspaces } from '../../application/job/workspaces.js';
import { ArchiveRejectedError } from '../../domain/job/job.errors.js';

const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 1024 * 1024 * 1024;
const MAX_FILES = 50_000;
const EXTRACTED_TYPES = new Set(['File', 'OldFile', 'ContiguousFile']);
const JOB_ID = /^[0-9a-f-]{36}$/;

export class FileSystemWorkspaces implements Workspaces {
  constructor(private readonly root: string) {}

  async extract(
    jobId: string,
    archive: ReadableStream<Uint8Array>,
    signal: AbortSignal,
  ): Promise<WorkspaceContents> {
    const target = path.join(this.directory(jobId), 'repo');
    await this.remove(jobId);
    await fs.mkdir(target, { recursive: true });

    const limits = new AbortController();
    let rejection: string | undefined;
    const reject = (reason: string) => {
      rejection ??= reason;
      limits.abort();
    };

    let archiveBytes = 0;
    const archiveLimit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        archiveBytes += chunk.length;
        if (archiveBytes > MAX_ARCHIVE_BYTES)
          reject(`it is larger than ${MAX_ARCHIVE_BYTES} bytes`);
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
        if (fileCount > MAX_FILES) reject(`it has more than ${MAX_FILES} files`);
        if (byteCount > MAX_EXTRACTED_BYTES)
          reject(`it expands to more than ${MAX_EXTRACTED_BYTES} bytes`);
        return rejection === undefined;
      },
    });

    try {
      await pipeline(Readable.fromWeb(archive), archiveLimit, unpack, {
        signal: AbortSignal.any([signal, limits.signal]),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      if (rejection === undefined && isTarError(error)) reject('it is not a valid tar.gz archive');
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

function isTarError(error: unknown): boolean {
  return error instanceof Error && 'tarCode' in error;
}
