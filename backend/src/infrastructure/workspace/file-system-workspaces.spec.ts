import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { byteStream, type TarEntry, tarball } from '../../../test/support/tarball.js';
import { ArchiveRejectedError, ArchiveUnreadableError } from '../../domain/job/job.errors.js';
import { FileSystemWorkspaces } from './file-system-workspaces.js';

const exists = (file: string) =>
  fs.lstat(file).then(
    () => true,
    () => false,
  );

const LIMITS = { archiveBytes: 64 * 1024, extractedBytes: 4096, files: 5 };

describe('FileSystemWorkspaces', () => {
  let base: string;
  let root: string;
  let workspaces: FileSystemWorkspaces;

  beforeEach(async () => {
    base = await fs.mkdtemp(path.join(os.tmpdir(), 'workspaces-spec-'));
    root = path.join(base, 'root');
    workspaces = new FileSystemWorkspaces(root, LIMITS);
  });

  afterEach(() => fs.rm(base, { recursive: true, force: true }));

  const extract = (jobId: string, archive: Buffer | readonly TarEntry[], signal?: AbortSignal) =>
    workspaces.extract(
      jobId,
      byteStream(Buffer.isBuffer(archive) ? archive : tarball(archive)),
      signal ?? new AbortController().signal,
    );
  const repo = (jobId: string, ...segments: string[]) =>
    path.join(root, jobId, 'repo', ...segments);

  describe('extract', () => {
    it('unpacks below the archive top-level folder and counts files and bytes', async () => {
      const jobId = randomUUID();

      const contents = await extract(jobId, [
        { path: 'acme-lib-abc123/', type: 'Directory' },
        { path: 'acme-lib-abc123/package.json', body: '{}' },
        { path: 'acme-lib-abc123/src/a.ts', body: 'export const a = 1;\n' },
      ]);

      expect(contents).toEqual({ fileCount: 2, byteCount: 22 });
      expect(await fs.readFile(repo(jobId, 'src', 'a.ts'), 'utf8')).toBe('export const a = 1;\n');
      expect(await workspaces.hasFile(jobId, 'src/a.ts')).toBe(true);
    });

    it('drops symbolic links, hard links and special files instead of creating them', async () => {
      const jobId = randomUUID();

      const contents = await extract(jobId, [
        { path: 'p/a.ts', body: 'x' },
        { path: 'p/passwd', type: 'SymbolicLink', linkpath: '/etc/passwd' },
        { path: 'p/up', type: 'SymbolicLink', linkpath: '../..' },
        { path: 'p/hard', type: 'Link', linkpath: 'p/a.ts' },
        { path: 'p/pipe', type: 'FIFO' },
      ]);

      expect(contents.fileCount).toBe(1);
      for (const name of ['passwd', 'up', 'hard', 'pipe']) {
        expect(await exists(repo(jobId, name))).toBe(false);
      }
    });

    it('refuses an entry that climbs out of the workspace and writes nothing outside', async () => {
      const jobId = randomUUID();

      await expect(
        extract(jobId, [
          { path: 'p/a.ts', body: 'x' },
          { path: 'p/../../escape.txt', body: 'pwned' },
        ]),
      ).rejects.toThrow(ArchiveRejectedError);

      expect(await exists(path.join(root, 'escape.txt'))).toBe(false);
      expect(await exists(path.join(root, jobId, 'escape.txt'))).toBe(false);
      expect(await exists(path.join(base, 'escape.txt'))).toBe(false);
    });

    it('keeps an entry with an absolute path inside the workspace', async () => {
      const jobId = randomUUID();
      const target = path.join(base, 'absolute.txt');

      const contents = await extract(jobId, [{ path: target, body: 'pwned' }]);

      expect(contents.fileCount).toBe(1);
      expect(await exists(target)).toBe(false);
    });

    it('rejects more files than allowed', async () => {
      const files = Array.from({ length: 6 }, (_, i) => ({ path: `p/f${i}.ts`, body: 'x' }));

      await expect(extract(randomUUID(), files)).rejects.toThrow(
        new ArchiveRejectedError('it has more than 5 files'),
      );
    });

    it('rejects entries that declare more bytes than allowed, before reading them', async () => {
      await expect(
        extract(randomUUID(), [{ path: 'p/huge.bin', size: 2 * 1024 * 1024 * 1024 }]),
      ).rejects.toThrow(new ArchiveRejectedError('it expands to more than 4096 bytes'));
    });

    it('rejects a download larger than allowed', async () => {
      await expect(extract(randomUUID(), randomBytes(LIMITS.archiveBytes + 1))).rejects.toThrow(
        new ArchiveRejectedError(`it is larger than ${LIMITS.archiveBytes} bytes`),
      );
    });

    it.each([
      ['plain text', Buffer.from('not an archive at all')],
      ['a gzip of plain text', gzipSync(Buffer.from('not a tar archive'.repeat(64)))],
    ])('rejects %s', async (_, bytes) => {
      await expect(extract(randomUUID(), bytes)).rejects.toThrow(ArchiveRejectedError);
    });

    it('says why tar could not read a truncated archive', async () => {
      const whole = tarball([{ path: 'p/a.ts', body: 'x'.repeat(4096) }]);
      const result = extract(randomUUID(), whole.subarray(0, whole.length / 2));

      await expect(result).rejects.toBeInstanceOf(ArchiveUnreadableError);
      await expect(result).rejects.toThrow(/not a valid tar\.gz archive \(.+\)/);
    });

    it('rejects an archive without files', async () => {
      await expect(extract(randomUUID(), [{ path: 'p/', type: 'Directory' }])).rejects.toThrow(
        new ArchiveRejectedError('it contains no files'),
      );
    });

    it('stops with the abort reason, not a rejection, when the caller aborts', async () => {
      const controller = new AbortController();
      controller.abort();

      const result = extract(randomUUID(), [{ path: 'p/a.ts', body: 'x' }], controller.signal);

      await expect(result).rejects.toThrow();
      await expect(result).rejects.not.toBeInstanceOf(ArchiveRejectedError);
    });

    it('replaces what an earlier extraction for the same job left', async () => {
      const jobId = randomUUID();
      await extract(jobId, [{ path: 'p/old.ts', body: 'x' }]);

      await extract(jobId, [{ path: 'p/new.ts', body: 'x' }]);

      expect(await workspaces.hasFile(jobId, 'old.ts')).toBe(false);
      expect(await workspaces.hasFile(jobId, 'new.ts')).toBe(true);
    });
  });

  describe('hasFile', () => {
    it('answers only for regular files at plain relative paths inside the workspace', async () => {
      const jobId = randomUUID();
      await extract(jobId, [{ path: 'p/src/a.ts', body: 'x' }]);
      await fs.writeFile(path.join(base, 'outside.ts'), 'x');

      expect(await workspaces.hasFile(jobId, 'src/a.ts')).toBe(true);
      expect(await workspaces.hasFile(jobId, 'src')).toBe(false);
      expect(await workspaces.hasFile(jobId, 'src//a.ts')).toBe(false);
      expect(await workspaces.hasFile(jobId, '../../../outside.ts')).toBe(false);
      expect(await workspaces.hasFile(jobId, path.join(base, 'outside.ts'))).toBe(false);
      expect(await workspaces.hasFile('../..', 'outside.ts')).toBe(false);
    });
  });

  it('refuses a job id that is not a UUID, so it cannot name another path', async () => {
    await expect(workspaces.remove('../..')).rejects.toThrow('Invalid job id for a workspace');
    await expect(extract('../escape', [{ path: 'p/a.ts', body: 'x' }])).rejects.toThrow(
      'Invalid job id for a workspace',
    );
    expect(await exists(base)).toBe(true);
  });

  it('moves a workspace to another job, and reports a missing one', async () => {
    const from = randomUUID();
    const to = randomUUID();
    await extract(from, [{ path: 'p/a.ts', body: 'x' }]);

    expect(await workspaces.move(from, to)).toBe(true);
    expect(await workspaces.hasFile(to, 'a.ts')).toBe(true);
    expect(await workspaces.hasFile(from, 'a.ts')).toBe(false);
    expect(await workspaces.move(randomUUID(), randomUUID())).toBe(false);
  });
});
