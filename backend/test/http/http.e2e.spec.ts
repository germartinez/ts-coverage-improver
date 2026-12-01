import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type {
  DomainErrorResponse,
  ImprovementListResponse,
  ImprovementResponse,
  RepositoryFilesResponse,
  RepositoryResponse,
} from '@ts-coverage-improver/api-types';
import { randomBytes, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  COVERAGE_RUNNER,
  type CoverageRunner,
  type ScanSandbox,
  type TestRun,
} from '../../src/application/coverage/coverage-runner.js';
import { ClaimNextJobUseCase } from '../../src/application/job/claim-next-job.js';
import { FailUnfinishedJobUseCase } from '../../src/application/job/fail-unfinished-job.js';
import { RecoverInterruptedJobsUseCase } from '../../src/application/job/recover-interrupted-jobs.js';
import {
  REPOSITORY_ARCHIVE_SOURCE,
  type RepositoryArchiveSource,
} from '../../src/application/workspace/repository-archive.js';
import { RunScanUseCase } from '../../src/application/job/run-scan.js';
import { RunSyncUseCase } from '../../src/application/job/run-sync.js';
import { RunImprovementUseCase } from '../../src/application/improvement/run-improvement.js';
import {
  REPOSITORY_FILES_SOURCE,
  type RepositoryFilesSource,
} from '../../src/application/repository/repository-files.source.js';
import { CoverageCount, FileCoverage } from '../../src/domain/coverage/coverage.js';
import { CommitSha } from '../../src/domain/repository/commit-sha.js';
import { AppModule, configureHttp } from '../../src/bootstrap/app.module.js';
import { loadAppConfig } from '../../src/infrastructure/config/app-config.js';
import { JobWorker } from '../../src/infrastructure/worker/job-worker.js';
import { byteStream, tarball } from '../support/tarball.js';

const COMMIT = CommitSha.parse('a'.repeat(40));
const TARGET = 'src/sum.ts';

const metrics = (covered: number, total: number) => ({
  statements: CoverageCount.of(covered, total),
  branches: CoverageCount.of(covered, total),
  functions: CoverageCount.of(covered, total),
  lines: CoverageCount.of(covered, total),
});

class FakeArchiveSource implements RepositoryArchiveSource {
  private open!: () => void;
  private readonly gate = new Promise<void>((resolve) => (this.open = resolve));

  release(): void {
    this.open();
  }

  async resolveCommit(): Promise<CommitSha> {
    await this.gate;
    return COMMIT;
  }

  download(): Promise<ReadableStream<Uint8Array>> {
    return Promise.resolve(
      byteStream(
        tarball([
          { path: 'acme-widgets-aaaaaaa/package.json', body: '{"name":"widgets"}' },
          { path: `acme-widgets-aaaaaaa/${TARGET}`, body: 'export const sum = (a, b) => a + b;' },
        ]),
      ),
    );
  }
}

const fakeCoverageRunner: CoverageRunner = {
  fingerprint: 'fake-runner',
  removeLeftovers: () => Promise.resolve(0),
  release: () => Promise.resolve(),
  open: (): Promise<ScanSandbox> =>
    Promise.resolve({
      install: () => Promise.resolve({ lockfile: null }),
      test: (): Promise<TestRun> =>
        Promise.resolve({
          testCount: 3,
          failedTests: 0,
          failedSuites: 0,
          files: [FileCoverage.of(TARGET, metrics(2, 10))],
          testFiles: [],
        }),
      close: () => Promise.resolve(),
    }),
};

const fakeFilesSource: RepositoryFilesSource = {
  listFiles: () =>
    Promise.resolve({
      files: [{ path: 'package.json' }, { path: TARGET }],
      truncated: false,
    }),
};

describe('HTTP API (end to end)', () => {
  let dataDir: string;
  let app: INestApplication;
  let archives: FakeArchiveSource;
  let baseUrl: string;

  beforeAll(async () => {
    dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ts-coverage-e2e-'));
    const config = loadAppConfig({
      NODE_ENV: 'test',
      DATA_DIR: dataDir,
      LOG_LEVEL: 'error',
      SECRETS_KEY: randomBytes(32).toString('base64'),
      WORKER_CONCURRENCY: '1',
    });
    archives = new FakeArchiveSource();

    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
      .overrideProvider(REPOSITORY_ARCHIVE_SOURCE)
      .useValue(archives)
      .overrideProvider(REPOSITORY_FILES_SOURCE)
      .useValue(fakeFilesSource)
      .overrideProvider(COVERAGE_RUNNER)
      .useValue(fakeCoverageRunner)
      .overrideProvider(JobWorker)
      .useFactory({
        inject: [
          ClaimNextJobUseCase,
          RecoverInterruptedJobsUseCase,
          FailUnfinishedJobUseCase,
          RunSyncUseCase,
          RunScanUseCase,
          RunImprovementUseCase,
        ],
        factory: (
          claim: ClaimNextJobUseCase,
          recover: RecoverInterruptedJobsUseCase,
          failUnfinished: FailUnfinishedJobUseCase,
          sync: RunSyncUseCase,
          scan: RunScanUseCase,
          improve: RunImprovementUseCase,
        ) => new JobWorker(claim, recover, failUnfinished, { sync, scan, improve }, 1, 20),
      })
      .compile();

    app = moduleRef.createNestApplication({ logger: false });
    configureHttp(app, config);
    await app.listen(0, '127.0.0.1');
    const { port } = (app.getHttpServer() as Server).address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}/api/v1`;
  });

  afterAll(async () => {
    archives?.release();
    await app?.close();
    if (dataDir) await fs.rm(dataDir, { recursive: true, force: true });
  });

  async function call<T>(method: string, route: string, body?: unknown) {
    const response = await fetch(`${baseUrl}${route}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as T };
  }

  it('registers a repository, requests an improvement and follows it until it stops', async () => {
    const registered = await call<RepositoryResponse>('POST', '/repositories', {
      repository: 'acme/widgets',
    });
    expect(registered.status).toBe(201);
    const repositoryId = registered.body.id;

    const duplicate = await call<DomainErrorResponse>('POST', '/repositories', {
      repository: 'ACME/Widgets',
    });
    expect(duplicate.status).toBe(409);

    const invalidBody = await call('POST', `/repositories/${repositoryId}/improvements`, {});
    expect(invalidBody.status).toBe(400);

    const notCoverable = await call<DomainErrorResponse>(
      'POST',
      `/repositories/${repositoryId}/improvements`,
      { path: 'package.json' },
    );
    expect(notCoverable.status).toBe(422);
    expect(notCoverable.body.code).toBe('INVALID_IMPROVEMENT_TARGET');

    const escaping = await call<DomainErrorResponse>(
      'POST',
      `/repositories/${repositoryId}/improvements`,
      { path: '../outside.ts' },
    );
    expect(escaping.status).toBe(422);

    const unknownRepository = await call<DomainErrorResponse>(
      'POST',
      `/repositories/${randomUUID()}/improvements`,
      { path: TARGET },
    );
    expect(unknownRepository.status).toBe(404);

    const synced = await call('POST', `/repositories/${repositoryId}/syncs`);
    expect(synced.status).toBe(202);

    const requested = await call<ImprovementResponse>(
      'POST',
      `/repositories/${repositoryId}/improvements`,
      { path: TARGET },
    );
    expect(requested.status).toBe(202);
    expect(requested.body).toMatchObject({
      repositoryId,
      path: TARGET,
      baseline: null,
      job: { type: 'improve', status: 'queued', target: TARGET },
    });
    const improvementId = requested.body.id;

    const again = await call<DomainErrorResponse>(
      'POST',
      `/repositories/${repositoryId}/improvements`,
      { path: TARGET },
    );
    expect(again.status).toBe(409);

    archives.release();
    const finished = await vi.waitFor(
      async () => {
        const { body } = await call<ImprovementResponse>('GET', `/improvements/${improvementId}`);
        expect(body.job.status).toBe('failed');
        return body;
      },
      { timeout: 10_000, interval: 50 },
    );

    expect(finished.job.failure?.code).toBe('AI_UNAVAILABLE');
    expect(finished.candidate).toBeNull();
    expect(finished.baseline).toMatchObject({
      commitSha: COMMIT.value,
      target: { lines: { covered: 2, total: 10, percentage: 20 } },
      tests: { total: 3, failed: 0, failedSuites: 0 },
    });

    const listed = await call<ImprovementListResponse>(
      'GET',
      `/repositories/${repositoryId}/improvements?path=${encodeURIComponent(TARGET)}`,
    );
    expect(listed.body.items.map((item) => item.id)).toEqual([improvementId]);

    const files = await call<RepositoryFilesResponse>('GET', `/repositories/${repositoryId}/files`);
    expect(files.body.commitSha).toBe(COMMIT.value);
    expect(files.body).toMatchObject({
      total: 2,
      limit: 100,
      offset: 0,
      summary: { files: 2, coverable: 1, measured: 1 },
    });

    expect(files.body.items.find((file) => file.path === TARGET)).toMatchObject({
      coverable: true,
      needsImprovement: true,
    });

    const paged = await call<RepositoryFilesResponse>(
      'GET',
      `/repositories/${repositoryId}/files?limit=1&offset=1`,
    );
    expect(paged.body.items.map((file) => file.path)).toEqual([TARGET]);
    expect(paged.body).toMatchObject({ total: 2, limit: 1, offset: 1 });

    const tooMany = await call('GET', `/repositories/${repositoryId}/files?limit=501`);
    expect(tooMany.status).toBe(400);

    const retried = await call('POST', `/repositories/${repositoryId}/improvements`, {
      path: TARGET,
    });
    expect(retried.status).toBe(202);
  });
});
