import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import { CoverageCount, FileCoverage } from '../../domain/coverage/coverage.js';
import {
  canonicalPath,
  containerArgs,
  INSTALL_ENV,
  copyContainerArgs,
  DockerCoverageRunner,
  filesInSource,
  readLockfile,
  safeExcerpt,
} from './docker-coverage-runner.js';
import { SandboxUnavailableError } from '../../domain/coverage/coverage.errors.js';
import { LOCKFILE_BEGIN, LOCKFILE_END } from './sandbox-scripts.js';

const args = (network: string) =>
  containerArgs({
    name: 'ts-coverage-test-1',
    image: 'node:24-slim',
    volume: 'ts-coverage-0b1c2d3e-0000-4000-8000-000000000001',
    network,
    user: '501:20',
    script: 'echo ok',
    label: 'ts-coverage-improver.instance=abc123',
  });

const valueOf = (list: string[], flag: string) => list[list.indexOf(flag) + 1];

describe('containerArgs', () => {
  it('locks the container down', () => {
    const list = args('none');

    expect(list).toContain('--read-only');
    expect(valueOf(list, '--cap-drop')).toBe('ALL');
    expect(valueOf(list, '--security-opt')).toBe('no-new-privileges');
    expect(valueOf(list, '--user')).toBe('501:20');
    expect(valueOf(list, '--mount')).toBe(
      'type=volume,source=ts-coverage-0b1c2d3e-0000-4000-8000-000000000001,target=/work',
    );
    expect(list.join(' ')).not.toContain('type=bind');
    expect(list.slice(-4)).toEqual(['node:24-slim', 'sh', '-c', 'echo ok']);
    expect(list[0]).toBe('create');
  });

  it('joins only the network it is given, never the default bridge', () => {
    expect(valueOf(args('none'), '--network')).toBe('none');
    expect(valueOf(args('ts-coverage-egress-1'), '--network')).toBe('ts-coverage-egress-1');
  });

  it('passes no credentials into the container', () => {
    const env = args('ts-coverage-egress-1').filter(
      (_, index, list) => list[index - 1] === '--env',
    );

    expect(env.map((entry) => entry.split('=')[0])).toEqual(['HOME', 'CI', 'npm_config_cache']);
  });

  it('passes test variables only as an env file, never as values on the command line', () => {
    const list = containerArgs({
      name: 'ts-coverage-test-1',
      image: 'node:24-slim',
      volume: 'ts-coverage-0b1c2d3e-0000-4000-8000-000000000001',
      network: 'none',
      user: '501:20',
      script: 'echo ok',
      label: 'ts-coverage-improver.instance=abc123',
      envFile: '/tmp/ts-coverage-env-x/test.env',
    });

    expect(valueOf(list, '--env-file')).toBe('/tmp/ts-coverage-env-x/test.env');
    expect(list.indexOf('--env-file')).toBeLessThan(list.indexOf('node:24-slim'));
  });

  it('overrides the npm settings a repository .npmrc could use to run its own files', () => {
    expect(INSTALL_ENV).toMatchObject({
      npm_config_ignore_scripts: 'true',
      npm_config_git: 'git',
      npm_config_script_shell: '/bin/sh',
      npm_config_shell: '/bin/sh',
    });
  });

  it('labels the container with this backend instance', () => {
    expect(valueOf(args('none'), '--label')).toBe('ts-coverage-improver.instance=abc123');
  });

  it('adds step-specific environment values', () => {
    const list = containerArgs({
      name: 'ts-coverage-install-1',
      image: 'node:24-slim',
      volume: 'ts-coverage-0b1c2d3e-0000-4000-8000-000000000001',
      network: 'ts-coverage-egress-1',
      user: '501:20',
      script: 'echo ok',
      label: 'ts-coverage-improver.instance=abc123',
      env: { YARN_IGNORE_PATH: '1' },
    });

    expect(list).toContain('YARN_IGNORE_PATH=1');
  });
});

describe('copyContainerArgs', () => {
  const list = copyContainerArgs({
    name: 'ts-coverage-copy-1',
    image: 'node:24-slim',
    source: '/data/workspaces/sync-1/repo',
    volume: 'ts-coverage-0b1c2d3e-0000-4000-8000-000000000001',
    owner: '501:20',
    label: 'ts-coverage-improver.instance=abc123',
  });

  it('mounts the synced files read-only and writes only into the volume', () => {
    expect(list).toContain('type=bind,source=/data/workspaces/sync-1/repo,target=/src,readonly');
    expect(list).toContain(
      'type=volume,source=ts-coverage-0b1c2d3e-0000-4000-8000-000000000001,target=/work',
    );
    expect(list.at(-1)).toBe('cp -R /src/. /work/ && chown -R 501:20 /work');
  });

  it('runs without network and with only the capabilities a copy needs', () => {
    expect(valueOf(list, '--network')).toBe('none');
    expect(list).toContain('--read-only');
    expect(valueOf(list, '--cap-drop')).toBe('ALL');
    expect(list.filter((_, index) => list[index - 1] === '--cap-add')).toEqual([
      'CHOWN',
      'DAC_OVERRIDE',
      'FOWNER',
    ]);
  });
});

describe('filesInSource', () => {
  const covered = (file: string) =>
    FileCoverage.of(file, {
      statements: CoverageCount.of(100, 200),
      branches: CoverageCount.of(100, 200),
      functions: CoverageCount.of(100, 200),
      lines: CoverageCount.of(100, 200),
    });

  it('keeps only regular files that exist in the synced source', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'source-'));
    try {
      await fs.mkdir(path.join(dir, 'src', 'folder.ts'), { recursive: true });
      await fs.writeFile(path.join(dir, 'src', 'a.ts'), '');
      await fs.symlink(path.join(dir, 'src', 'a.ts'), path.join(dir, 'src', 'link.ts'));

      const kept = await filesInSource(
        [
          covered('src/a.ts'),
          covered('src/generated-during-the-run.ts'),
          covered('src/folder.ts'),
          covered('src/link.ts'),
        ],
        dir,
      );

      expect(kept.map((file) => file.path)).toEqual(['src/a.ts']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('safeExcerpt', () => {
  const ESC = String.fromCharCode(27);
  const BEL = String.fromCharCode(7);

  it('removes terminal escape sequences and control characters', () => {
    const raw = `npm ERR! ${ESC}[31mboom${ESC}[0m ${ESC}]0;title${BEL}\r\0done\tok`;

    expect(safeExcerpt(raw)).toBe('npm ERR! boom done ok');
  });

  it('removes bidirectional and zero-width characters that disguise text', () => {
    expect(safeExcerpt('safe‮txt.exe​⁦x⁩')).toBe('safe txt.exe x');
  });

  it('bounds the length', () => {
    expect(safeExcerpt('x'.repeat(5000))).toHaveLength(200);
  });
});

describe('canonicalPath', () => {
  it('gives the same path through a symlink, including for folders not created yet', async () => {
    const dir = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'canonical-')));
    try {
      await fs.mkdir(path.join(dir, 'real'));
      await fs.symlink(path.join(dir, 'real'), path.join(dir, 'alias'));

      expect(canonicalPath(path.join(dir, 'alias', 'workspaces'))).toBe(
        path.join(dir, 'real', 'workspaces'),
      );
      expect(canonicalPath(path.join(dir, 'alias'))).toBe(path.join(dir, 'real'));
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});

describe('DockerCoverageRunner image', () => {
  const PINNED = `node:24-slim@sha256:${'a'.repeat(64)}`;

  afterEach(() => vi.restoreAllMocks());

  it.each([
    ['warns about an image given only by tag', 'node:24-slim', 1],
    ['accepts an image pinned by digest', PINNED, 0],
  ])('%s', (_, image, warnings) => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    new DockerCoverageRunner(os.tmpdir(), { image, timeoutMinutes: 1 });

    expect(warn).toHaveBeenCalledTimes(warnings);
  });

  it('changes the fingerprint when the pinned digest changes', () => {
    const fingerprint = (image: string) =>
      new DockerCoverageRunner(os.tmpdir(), { image, timeoutMinutes: 1 }).fingerprint;

    expect(fingerprint(PINNED)).not.toBe(fingerprint(`node:24-slim@sha256:${'b'.repeat(64)}`));
  });
});

describe('readLockfile', () => {
  const printed = (content: Buffer | string) =>
    `npm notice\n${LOCKFILE_BEGIN}\n${Buffer.from(content).toString('base64')}\n${LOCKFILE_END}\n`;

  it('decodes the lockfile printed between the markers', () => {
    expect(readLockfile(printed('{"lockfileVersion":3}'), 'package-lock.json')).toEqual({
      path: 'package-lock.json',
      content: '{"lockfileVersion":3}',
    });
  });

  it('refuses a missing, malformed or binary lockfile', () => {
    expect(() => readLockfile('no markers', 'package-lock.json')).toThrow(SandboxUnavailableError);
    expect(() =>
      readLockfile(`${LOCKFILE_BEGIN}\nnot base64!\n${LOCKFILE_END}`, 'yarn.lock'),
    ).toThrow('could not be read');
    expect(() => readLockfile(printed(Buffer.from([0xff, 0xfe])), 'yarn.lock')).toThrow(
      'not UTF-8',
    );
  });
});
