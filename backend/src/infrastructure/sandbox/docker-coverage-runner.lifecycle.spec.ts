import { createHash } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import {
  CoverageNotProducedError,
  DependencyInstallFailedError,
  SandboxUnavailableError,
} from '../../domain/coverage/coverage.errors.js';
import { canonicalPath, DockerCoverageRunner } from './docker-coverage-runner.js';

const SYNC_ID = '11111111-1111-4111-8111-111111111111';
const SCAN_ID = '22222222-2222-4222-8222-222222222222';
const LEAKY = 'dummy-value-1234';

const FAKE_DOCKER = `#!/bin/sh
state="$FAKE_DOCKER_STATE"
echo "$*" >> "$state/commands"
case "$1" in
  volume)
    if [ "$2" = "inspect" ]; then [ -f "$state/prepared-exists" ] && exit 0; exit 1; fi
    if [ "$2" = "create" ] && [ -f "$state/volume-fails" ]; then
      echo "Error response from daemon: ${LEAKY}" >&2; exit 1
    fi
    [ "$2" = "create" ] && echo "$5"; exit 0 ;;
  ps) exit 0 ;;
  version) [ -f "$state/daemon-down" ] && exit 1; echo 29.0.0; exit 0 ;;
  create)
    if [ -f "$state/create-fails" ]; then echo "container output ${LEAKY}" >&2; exit 125; fi
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "--env-file" ]; then echo "$arg" > "$state/env-file-path"; cp "$arg" "$state/env-file-content"; fi
      case "$prev:$arg" in
        --mount:*target=/overlay,readonly) overlay="\${arg#type=bind,source=}"; cp -R "\${overlay%,target=/overlay,readonly}" "$state/overlay" ;;
      esac
      prev="$arg"
    done
    echo fake-container-id; exit 0 ;;
  start)
    case "$3" in
      ts-coverage-test-*)
        if [ -f "$state/env-file-path" ]; then
          if [ -e "$(cat "$state/env-file-path")" ]; then echo yes > "$state/env-at-start"; else echo no > "$state/env-at-start"; fi
        fi
        echo "container output ${LEAKY}"; echo "container error ${LEAKY}" >&2; exit 125 ;;
      ts-coverage-install-*)
        if [ -f "$state/install-fails" ]; then
          printf 'npm ERR! \\033[31mboom\\033[0m \\033]0;title\\007 \\342\\200\\256reversed ${LEAKY}\\r\\n'
          exit 1
        fi
        exit 0 ;;
      *) exit 0 ;;
    esac ;;
  *) exit 0 ;;
esac
`;

describe('DockerCoverageRunner lifecycle (fake docker)', () => {
  let root: string;
  let state: string;
  let tmp: string;
  let runner: DockerCoverageRunner;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-root-'));
    state = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-state-'));
    tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-tmp-'));
    const bin = path.join(root, 'bin');
    await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'docker'), FAKE_DOCKER, { mode: 0o755 });
    const repo = path.join(root, 'workspaces', SYNC_ID, 'repo');
    await fs.mkdir(repo, { recursive: true });
    await fs.writeFile(
      path.join(repo, 'package.json'),
      JSON.stringify({ devDependencies: { jest: '30.0.0' }, scripts: { test: 'jest' } }),
    );
    vi.stubEnv('PATH', `${bin}:${process.env.PATH ?? ''}`);
    vi.stubEnv('FAKE_DOCKER_STATE', state);
    vi.stubEnv('TMPDIR', tmp);
    runner = new DockerCoverageRunner(path.join(root, 'workspaces'), {
      image: 'node:24-slim',
      timeoutMinutes: 1,
    });
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await Promise.all(
      [root, state, tmp].map((dir) => fs.rm(dir, { recursive: true, force: true })),
    );
  });

  const signal = () => new AbortController().signal;

  it('deletes the env file once the container exists, before it starts', async () => {
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal());

    await sandbox.test({ API_KEY: LEAKY }, signal()).catch(() => undefined);

    expect(await fs.readFile(path.join(state, 'env-file-content'), 'utf8')).toBe(
      `API_KEY=${LEAKY}\n`,
    );
    expect((await fs.readFile(path.join(state, 'env-at-start'), 'utf8')).trim()).toBe('no');
    expect(await fs.readdir(tmp)).toEqual([]);
  });

  it('never puts container output into the error, even on exit code 125', async () => {
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal());

    const error = await sandbox.test({}, signal()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CoverageNotProducedError);
    expect((error as Error).message).toBe(
      'The test run produced no coverage: exit code 125, no results were written',
    );
    expect(JSON.stringify(error)).not.toContain(LEAKY);
  });

  it('answers with fixed messages when a container cannot be created', async () => {
    await fs.writeFile(path.join(state, 'create-fails'), '');

    const created = await runner.open(SCAN_ID, SYNC_ID, signal()).catch((e: unknown) => e);
    await fs.writeFile(path.join(state, 'daemon-down'), '');
    const down = await runner.open(SCAN_ID, SYNC_ID, signal()).catch((e: unknown) => e);

    expect(created).toBeInstanceOf(SandboxUnavailableError);
    expect((created as Error).message).toContain('the sandbox container could not be created');
    expect((down as Error).message).toContain('Docker is not running');
    expect(`${(created as Error).message}${(down as Error).message}`).not.toContain(LEAKY);
  });

  it('logs why a volume could not be created but keeps it out of the error', async () => {
    await fs.writeFile(path.join(state, 'volume-fails'), '');
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const error = await runner.open(SCAN_ID, SYNC_ID, signal()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(SandboxUnavailableError);
    expect((error as Error).message).toBe(
      'The isolated sandbox is not available: the docker volume command failed',
    );
    expect(JSON.stringify(error)).not.toContain(LEAKY);
    expect(warn).toHaveBeenCalledWith('A docker command failed', {
      command: 'volume',
      reason: `docker volume exited with 1: Error response from daemon: ${LEAKY}`,
    });
  });

  it('removes every container once its step ends, whatever the outcome', async () => {
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal());
    await sandbox.install(signal());
    await sandbox.test({}, signal()).catch(() => undefined);

    const commands = (await fs.readFile(path.join(state, 'commands'), 'utf8')).split('\n');
    for (const step of ['copy', 'install', 'test']) {
      const name = `ts-coverage-${step}-${SCAN_ID}`;
      const started = commands.indexOf(`start --attach ${name}`);
      expect(started).toBeGreaterThan(-1);
      expect(commands.indexOf(`rm --force ${name}`, started)).toBeGreaterThan(started);
    }
  });

  it('installs behind a per-step proxy on an internal network, removed even when the install fails', async () => {
    await fs.writeFile(path.join(state, 'install-fails'), '');
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal());

    await sandbox.install(signal()).catch(() => undefined);

    const commands = (await fs.readFile(path.join(state, 'commands'), 'utf8')).split('\n');
    const network = `ts-coverage-egress-${SCAN_ID}`;
    const at = (prefix: string) => commands.findIndex((line) => line.startsWith(prefix));
    expect(at(`network create --internal --label`)).toBeGreaterThan(-1);
    expect(
      commands.find((line) => line.startsWith(`create --rm --init --name ${network}`)),
    ).toContain('ALLOWED_HOSTS=registry.npmjs.org');
    expect(at(`network connect --alias egress-proxy ${network} ${network}`)).toBeGreaterThan(-1);
    const install = commands.find((line) => line.includes(`--name ts-coverage-install-${SCAN_ID}`));
    expect(install).toContain(`--network ${network}`);
    expect(install).toContain('HTTPS_PROXY=http://egress-proxy:3128');
    expect(at(`rm --force ${network}`)).toBeGreaterThan(
      at(`start --attach ts-coverage-install-${SCAN_ID}`),
    );
    expect(at(`network rm ${network}`)).toBeGreaterThan(at(`rm --force ${network}`));
    await sandbox.close();
  });

  it('stores a fixed install failure, not the install output', async () => {
    await fs.writeFile(path.join(state, 'install-fails'), '');
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal());

    const error = await sandbox.install(signal()).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DependencyInstallFailedError);
    expect((error as Error).message).toBe(
      'Installing the repository dependencies failed: exit code 1',
    );
  });

  it('copies candidate files in through a read-only folder that is deleted after the copy', async () => {
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal(), [
      { path: 'src/a.test.ts', content: 'test-a' },
      { path: 'test/deep/b.spec.ts', content: 'test-b' },
    ]);

    expect(await fs.readFile(path.join(state, 'overlay', 'src', 'a.test.ts'), 'utf8')).toBe(
      'test-a',
    );
    expect(
      await fs.readFile(path.join(state, 'overlay', 'test', 'deep', 'b.spec.ts'), 'utf8'),
    ).toBe('test-b');
    const commands = await fs.readFile(path.join(state, 'commands'), 'utf8');
    expect(commands).toContain('cp -R /src/. /work/ && cp -R /overlay/. /work/ && chown');
    expect(await fs.readdir(tmp)).toEqual([]);
    await sandbox.close();
  });

  it('refuses an overlay path that leaves the repository, before creating anything else', async () => {
    const error = await runner
      .open(SCAN_ID, SYNC_ID, signal(), [{ path: '../escape.test.ts', content: 'x' }])
      .catch((e: unknown) => e);

    expect(error).toMatchObject({ code: 'SANDBOX_UNAVAILABLE' });
    expect(await fs.readdir(tmp)).toEqual([]);
    const commands = await fs.readFile(path.join(state, 'commands'), 'utf8');
    expect(commands).not.toContain('create --rm');
    expect(commands).toContain(`volume rm --force ts-coverage-${SCAN_ID}`);
  });

  const PREPARED = `ts-coverage-prepared-${SYNC_ID}`;
  const candidate = [{ path: 'src/a.test.ts', content: 'test-a' }];
  const lines = async () => (await fs.readFile(path.join(state, 'commands'), 'utf8')).split('\n');

  it('installs the pristine copy, keeps it, then adds the candidate when no install is kept yet', async () => {
    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal(), candidate, { key: SYNC_ID });
    await sandbox.install(signal());
    await sandbox.close();

    const commands = await lines();
    const at = (fragment: string) => commands.findIndex((line) => line.includes(fragment));
    const firstCopy = commands.find((line) =>
      line.startsWith(`create --rm --name ts-coverage-copy-`),
    );
    expect(firstCopy).not.toContain('target=/overlay');
    expect(at(`start --attach ts-coverage-install-${SCAN_ID}`)).toBeLessThan(
      at(`target=/from,readonly`),
    );
    expect(commands.find((line) => line.includes('target=/from,readonly'))).toContain(
      `type=volume,source=${PREPARED},target=/to`,
    );
    expect(at('target=/overlay,readonly')).toBeGreaterThan(at('target=/from,readonly'));
    expect(
      commands.filter((line) => line.startsWith('start --attach ts-coverage-install')),
    ).toHaveLength(1);
    expect(await fs.readdir(tmp)).toEqual([]);
  });

  it('starts from the kept install and skips installing when the manifest is unchanged', async () => {
    await fs.writeFile(path.join(state, 'prepared-exists'), '');

    const sandbox = await runner.open(SCAN_ID, SYNC_ID, signal(), candidate, { key: SYNC_ID });
    expect(await sandbox.install(signal())).toEqual({ lockfile: null });
    await sandbox.close();

    const commands = await lines();
    expect(commands.find((line) => line.includes('target=/from,readonly'))).toContain(
      `type=volume,source=${PREPARED},target=/from,readonly`,
    );
    expect(commands.some((line) => line.includes('target=/overlay,readonly'))).toBe(true);
    expect(commands.some((line) => line.includes('ts-coverage-install-'))).toBe(false);
    expect(await fs.readdir(tmp)).toEqual([]);

    await runner.release({ key: SYNC_ID });
    expect(await lines()).toContain(`volume rm --force ${PREPARED}`);
  });

  it('removes only its own stale env folders at startup', async () => {
    const instance = createHash('sha256')
      .update(canonicalPath(path.join(root, 'workspaces')))
      .digest('hex')
      .slice(0, 16);
    const own = path.join(tmp, `ts-coverage-env-${instance}-AbC123`);
    const other = path.join(tmp, 'ts-coverage-env-0000000000000000-AbC123');
    const target = path.join(tmp, 'kept-target');
    await fs.mkdir(own, { mode: 0o700 });
    await fs.writeFile(path.join(own, 'test.env'), `API_KEY=${LEAKY}\n`, { mode: 0o600 });
    await fs.mkdir(other);
    await fs.mkdir(target);
    await fs.symlink(target, path.join(tmp, `ts-coverage-env-${instance}-Link12`));
    await fs.writeFile(path.join(tmp, `ts-coverage-env-${instance}-File12`), '');
    await fs.mkdir(path.join(tmp, `ts-coverage-overlay-${instance}-XyZ789`, 'src'), {
      recursive: true,
    });

    await runner.removeLeftovers();

    expect((await fs.readdir(tmp)).sort()).toEqual(
      [
        'kept-target',
        'ts-coverage-env-0000000000000000-AbC123',
        `ts-coverage-env-${instance}-File12`,
        `ts-coverage-env-${instance}-Link12`,
      ].sort(),
    );
  });
});
