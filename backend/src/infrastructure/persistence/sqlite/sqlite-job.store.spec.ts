import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { Job } from '../../../domain/job/job.js';
import { JobAlreadyActiveError } from '../../../domain/job/job.errors.js';
import { Repository } from '../../../domain/repository/repository.js';
import { RepositoryName } from '../../../domain/repository/repository-name.js';
import { openSqlite, runMigrations, type SqliteHandle } from './database.js';
import { SqliteJobStore } from './sqlite-job.store.js';
import { SqliteRepositoryStore } from './sqlite-repository.store.js';

const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, second));

describe('SqliteJobStore', () => {
  let sqlite: SqliteHandle;
  let jobs: SqliteJobStore;
  let repoA: Repository;
  let repoB: Repository;

  beforeEach(async () => {
    sqlite = openSqlite(':memory:');
    runMigrations(sqlite);
    jobs = new SqliteJobStore(sqlite);
    const repositories = new SqliteRepositoryStore(sqlite);
    repoA = Repository.register(crypto.randomUUID(), RepositoryName.parse('owner/a'), at(0));
    repoB = Repository.register(crypto.randomUUID(), RepositoryName.parse('owner/b'), at(0));
    await repositories.add(repoA);
    await repositories.add(repoB);
  });

  afterEach(() => sqlite.close());

  it('claims the oldest queued job and starts it', async () => {
    const newer = Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(2));
    const older = Job.queue(crypto.randomUUID(), repoB.id, 'sync', at(1));
    await jobs.add(newer);
    await jobs.add(older);

    const claimed = await jobs.claimNext(at(3));

    expect(claimed?.id).toBe(older.id);
    expect(claimed?.status).toBe('running');
    expect(claimed?.attempts).toBe(1);
  });

  it('refuses a second active job for the same repository', async () => {
    const first = Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(1));
    await jobs.add(first);

    await expect(jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(2)))).rejects.toThrow(
      JobAlreadyActiveError,
    );
  });

  it('only saves a job that is still running on the same attempt', async () => {
    await jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(1)));
    const claimed = await jobs.claimNext(at(2));
    const stale = await jobs.findLatest(repoA.id, 'sync');
    if (!claimed || !stale) throw new Error('expected the claimed job');

    claimed.enterStage('resolving');
    expect(await jobs.saveRunning(claimed)).toBe(true);

    await jobs.recoverInterrupted(at(3));
    stale.enterStage('downloading');
    expect(await jobs.saveRunning(stale)).toBe(false);
  });

  it('requeues interrupted jobs at startup, and fails them after the last attempt', async () => {
    await jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(1)));
    await jobs.claimNext(at(2));

    expect(await jobs.recoverInterrupted(at(3))).toBe(1);
    expect((await jobs.findLatest(repoA.id, 'sync'))?.status).toBe('queued');

    for (let attempt = 2; attempt <= 3; attempt += 1) {
      await jobs.claimNext(at(10 + attempt));
      await jobs.recoverInterrupted(at(20 + attempt));
    }
    const final = await jobs.findLatest(repoA.id, 'sync');
    expect(final?.status).toBe('failed');
    expect(final?.failure?.code).toBe('INTERRUPTED');
  });

  it('refuses a second active improvement of the same file but queues other files', async () => {
    await jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'improve', at(1), 'src/a.ts'));

    await expect(
      jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'improve', at(2), 'src/a.ts')),
    ).rejects.toThrow(JobAlreadyActiveError);
    await expect(
      jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'improve', at(3), 'src/b.ts')),
    ).resolves.toBe(undefined);
    await expect(jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(4)))).resolves.toBe(
      undefined,
    );
  });

  it('runs one job per repository at a time, whatever its type or target', async () => {
    await jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'improve', at(1), 'src/a.ts'));
    await jobs.add(Job.queue(crypto.randomUUID(), repoA.id, 'improve', at(2), 'src/b.ts'));
    await jobs.add(Job.queue(crypto.randomUUID(), repoB.id, 'sync', at(3)));

    const first = await jobs.claimNext(at(4));
    const second = await jobs.claimNext(at(5));
    const third = await jobs.claimNext(at(6));

    expect(first?.target).toBe('src/a.ts');
    expect(second?.repositoryId).toBe(repoB.id);
    expect(third).toBeUndefined();
  });

  describe('with a second process on the same database file', () => {
    let directory: string;
    let first: SqliteHandle;
    let second: SqliteHandle;

    beforeEach(async () => {
      directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ts-coverage-claim-'));
      const file = path.join(directory, 'app.sqlite');
      first = openSqlite(file);
      runMigrations(first);
      second = openSqlite(file);
      const repositories = new SqliteRepositoryStore(first);
      await repositories.add(repoA);
      await repositories.add(repoB);
    });

    afterEach(() => {
      first.close();
      second.close();
      fs.rmSync(directory, { recursive: true, force: true });
    });

    it('keeps another process from starting a job of the repository mid-claim', async () => {
      const claimer = new SqliteJobStore(first);
      const sync = Job.queue(crypto.randomUUID(), repoA.id, 'sync', at(1));
      const scan = Job.queue(crypto.randomUUID(), repoA.id, 'scan', at(2));
      await claimer.add(sync);
      await claimer.add(scan);
      second.connection.pragma('busy_timeout = 0');

      let otherProcess: unknown;
      const update = first.db.update.bind(first.db);
      vi.spyOn(first.db, 'update').mockImplementationOnce((table) => {
        try {
          second.connection
            .prepare("UPDATE jobs SET status = 'running', attempts = 1 WHERE id = ?")
            .run(scan.id);
          otherProcess = 'started the scan';
        } catch (error) {
          otherProcess = (error as { code?: unknown }).code;
        }
        return update(table);
      });

      expect((await claimer.claimNext(at(3)))?.id).toBe(sync.id);
      expect(otherProcess).toBe('SQLITE_BUSY');
      expect((await claimer.findById(scan.id))?.status).toBe('queued');
    });
  });
});
