import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import type {
  CoverageRunner,
  InstallResult,
  InstallReuse,
  OverlayFile,
  ScanSandbox,
  TestRun,
} from '../../application/coverage/coverage-runner.js';
import {
  CoverageNotProducedError,
  DependencyInstallFailedError,
  SandboxUnavailableError,
  ScanTimedOutError,
  SyncedFilesMissingError,
} from '../../domain/coverage/coverage.errors.js';
import type { FileCoverage } from '../../domain/coverage/coverage.js';
import { extractBetween, parseTestRun } from './coverage-summary.js';
import {
  checkedId,
  type ContainerResult,
  dockerFailureReason,
  DockerSteps,
  hostUser,
  isDirectory,
  removeFolder,
  removeStaleTempFolders,
  runDocker,
  safeExcerpt,
  sandboxInstance,
  type StepRun,
  writeEnvFile,
  writeOverlay,
} from './docker-steps.js';
import {
  COREPACK_HOME,
  installScript,
  LOCKFILE_BEGIN,
  LOCKFILE_END,
  testScript,
  updatesLockfile,
} from './sandbox-scripts.js';
import {
  DEFAULT_REGISTRY_HOSTS,
  egressNetworkArgs,
  egressNetworkName,
  EGRESS_ALIAS,
  egressProxyArgs,
  PROXY_ENV,
} from './egress-proxy.js';
import { detectTestSetup, type TestSetup } from './test-setup.js';

export { canonicalPath, safeExcerpt } from './docker-steps.js';

const NPM_REGISTRY = 'https://registry.npmjs.org';

export const INSTALL_ENV = {
  npm_config_ignore_scripts: 'true',
  npm_config_git: 'git',
  npm_config_script_shell: '/bin/sh',
  npm_config_shell: '/bin/sh',
  COREPACK_HOME,
  COREPACK_ENV_FILE: '0',
  COREPACK_ENABLE_AUTO_PIN: '0',
  COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
  COREPACK_ENABLE_UNSAFE_CUSTOM_URLS: '0',
  COREPACK_NPM_REGISTRY: NPM_REGISTRY,
  NODE_USE_ENV_PROXY: '1',
  YARN_IGNORE_PATH: '1',
  YARN_ENABLE_SCRIPTS: 'false',
  YARN_NODE_LINKER: 'node-modules',
  YARN_NPM_REGISTRY_SERVER: NPM_REGISTRY,
  YARN_REGISTRY: NPM_REGISTRY,
  YARN_ENABLE_GLOBAL_CACHE: 'false',
  YARN_CACHE_FOLDER: '/tmp/.yarn-cache',
  YARN_INSTALL_STATE_PATH: '/work/node_modules/.yarn-install-state.gz',
  YARN_ENABLE_TELEMETRY: '0',
};
export const TEST_ENV = {
  COREPACK_HOME,
  COREPACK_ENABLE_NETWORK: '0',
  COREPACK_ENV_FILE: '0',
  COREPACK_ENABLE_AUTO_PIN: '0',
  COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
};
const SANDBOX_VERSION = '5';
const PINNED_IMAGE = /@sha256:[0-9a-f]{64}$/;

type SandboxStep = 'copy' | 'install' | 'test';
const BEGIN = '__TS_COVERAGE_RESULTS_BEGIN__';
const END = '__TS_COVERAGE_RESULTS_END__';

export interface SandboxOptions {
  readonly image: string;
  readonly timeoutMinutes: number;
  readonly registryHosts?: readonly string[];
}

export class DockerCoverageRunner implements CoverageRunner {
  private readonly logger = new Logger(DockerCoverageRunner.name);
  private readonly steps = new DockerSteps(this.logger);

  readonly fingerprint: string;
  private readonly instance: string;
  private readonly label: string;

  constructor(
    private readonly workspacesRoot: string,
    private readonly options: SandboxOptions,
  ) {
    ({ instance: this.instance, label: this.label } = sandboxInstance(workspacesRoot));
    this.fingerprint = `image=${options.image};sandbox=${SANDBOX_VERSION}`;
    if (!PINNED_IMAGE.test(options.image)) {
      this.logger.warn(
        'SANDBOX_IMAGE is not pinned by digest: saved scans are reused even if the image behind its tag changes',
        { image: options.image },
      );
    }
  }

  async removeLeftovers(): Promise<number> {
    try {
      const filter = ['--filter', `label=${this.label}`];
      const containers = ids(await runDocker(['ps', '--all', '--quiet', ...filter]));
      if (containers.length > 0) await runDocker(['rm', '--force', ...containers]);
      const volumes = names(await runDocker(['volume', 'ls', '--quiet', ...filter]));
      if (volumes.length > 0) await runDocker(['volume', 'rm', '--force', ...volumes]);
      const networks = names(
        await runDocker(['network', 'ls', '--format', '{{.Name}}', ...filter]),
      );
      for (const network of networks) await runDocker(['network', 'rm', network]);
      const envFolders = await removeStaleTempFolders(this.instance);
      const removed = containers.length + volumes.length + networks.length + envFolders;
      if (removed > 0) {
        this.logger.warn('Removed leftover sandbox resources', {
          containers: containers.length,
          volumes: volumes.length,
          networks: networks.length,
          envFolders,
        });
      }
      return removed;
    } catch (error) {
      this.logger.warn('Could not check for leftover sandbox resources', {
        reason: dockerFailureReason(error),
      });
      return 0;
    }
  }

  async open(
    scanId: string,
    sourceWorkspaceId: string,
    signal: AbortSignal,
    overlay: readonly OverlayFile[] = [],
    reuse?: InstallReuse,
  ): Promise<ScanSandbox> {
    const source = this.repoDir(sourceWorkspaceId);
    if (!(await isDirectory(source))) throw new SyncedFilesMissingError();
    const setup = await detectTestSetup(source, overlay);
    const volume = `ts-coverage-${checkedId(scanId)}`;
    const prepared = reuse ? preparedVolumeName(reuse.key) : null;
    const fromPrepared = prepared !== null && (await this.volumeExists(prepared));

    await this.steps.createVolume(volume, this.label);
    let overlayFolder: string | undefined;
    try {
      overlayFolder = await writeOverlay(this.instance, overlay);
      if (fromPrepared) {
        await this.copyStep(
          scanId,
          volumeCopyArgs(this.copyOptions(scanId, prepared, volume)),
          signal,
        );
        if (overlayFolder) await this.addOverlay(scanId, overlayFolder, volume, signal);
      } else {
        await this.copyStep(
          scanId,
          copyContainerArgs({
            name: `ts-coverage-copy-${scanId}`,
            image: this.options.image,
            source,
            overlay: prepared ? undefined : overlayFolder,
            volume,
            owner: hostUser(),
            label: this.label,
          }),
          signal,
        );
      }
    } catch (error) {
      await removeFolder(overlayFolder);
      await this.steps.removeVolume(volume);
      throw error;
    }
    if (fromPrepared || !prepared) {
      await removeFolder(overlayFolder);
      overlayFolder = undefined;
    }

    const pending = overlayFolder;
    const pristine: TestSetup = {
      ...setup,
      manifestChanged: false,
      targets: setup.targets,
    };
    return {
      install: async (installSignal) => {
        try {
          if (fromPrepared) {
            if (setup.manifestChanged)
              return await this.install(scanId, volume, setup, installSignal);
            return { lockfile: null };
          }
          if (!prepared) return await this.install(scanId, volume, setup, installSignal);
          await this.install(scanId, volume, pristine, installSignal);
          await this.preserve(scanId, volume, prepared, installSignal);
          if (!pending) return { lockfile: null };
          await this.addOverlay(scanId, pending, volume, installSignal);
          return setup.manifestChanged
            ? await this.install(scanId, volume, setup, installSignal)
            : { lockfile: null };
        } finally {
          await removeFolder(pending);
        }
      },
      test: async (variables, testSignal) => {
        const script = testScript(setup, BEGIN, END);
        const envFolder = await writeEnvFile(this.instance, variables);
        let result: ContainerResult;
        try {
          result = await this.runContainer(
            scanId,
            'test',
            this.stepArgs(scanId, 'test', volume, script, 'none', TEST_ENV, envFolder?.file),
            testSignal,
            () => removeFolder(envFolder?.folder),
          );
        } finally {
          await removeFolder(envFolder?.folder);
        }
        const output = extractBetween(result.stdout, BEGIN, END);
        if (!output) {
          throw new CoverageNotProducedError(
            `exit code ${result.exitCode}, no results were written`,
          );
        }
        let run: TestRun;
        try {
          run = parseTestRun(output);
        } catch {
          throw new CoverageNotProducedError('the test results could not be read');
        }
        return { ...run, files: await filesInSource(run.files, source) };
      },
      close: async () => {
        await removeFolder(pending);
        await this.steps.removeVolume(volume);
      },
    };
  }

  async release(reuse: InstallReuse): Promise<void> {
    await this.steps.removeVolume(preparedVolumeName(reuse.key));
  }

  private async install(
    scanId: string,
    volume: string,
    setup: TestSetup,
    signal: AbortSignal,
  ): Promise<InstallResult> {
    const result = await this.runInstall(scanId, volume, installScript(setup), signal);
    return {
      lockfile: updatesLockfile(setup) ? readLockfile(result.stdout, setup.lockfile) : null,
    };
  }

  private async runInstall(
    scanId: string,
    volume: string,
    script: string,
    signal: AbortSignal,
  ): Promise<ContainerResult> {
    const network = egressNetworkName(scanId);
    let result: ContainerResult;
    await this.openEgress(network);
    try {
      result = await this.runContainer(
        scanId,
        'install',
        this.stepArgs(scanId, 'install', volume, script, network, {
          ...INSTALL_ENV,
          ...PROXY_ENV,
        }),
        signal,
      );
    } finally {
      await this.closeEgress(network);
    }
    if (result.exitCode !== 0) {
      this.logger.warn('Dependency install failed', {
        scanId,
        exitCode: result.exitCode,
        outputExcerpt: safeExcerpt(result.lastLine),
      });
      throw new DependencyInstallFailedError(`exit code ${result.exitCode}`);
    }
    return result;
  }

  private async preserve(
    scanId: string,
    volume: string,
    prepared: string,
    signal: AbortSignal,
  ): Promise<void> {
    await this.steps.removeVolume(prepared);
    await this.steps.createVolume(prepared, this.label);
    try {
      await this.copyStep(
        scanId,
        volumeCopyArgs(this.copyOptions(scanId, volume, prepared)),
        signal,
      );
    } catch (error) {
      await this.steps.removeVolume(prepared);
      throw error;
    }
  }

  private async addOverlay(
    scanId: string,
    folder: string,
    volume: string,
    signal: AbortSignal,
  ): Promise<void> {
    await this.copyStep(
      scanId,
      overlayCopyArgs({
        name: `ts-coverage-copy-${scanId}`,
        image: this.options.image,
        overlay: folder,
        volume,
        owner: hostUser(),
        label: this.label,
      }),
      signal,
    );
  }

  private copyOptions(scanId: string, from: string, to: string) {
    return {
      name: `ts-coverage-copy-${scanId}`,
      image: this.options.image,
      from,
      to,
      owner: hostUser(),
      label: this.label,
    };
  }

  private async copyStep(scanId: string, args: readonly string[], signal: AbortSignal) {
    const copy = await this.runContainer(scanId, 'copy', args, signal);
    if (copy.exitCode !== 0) {
      throw new SandboxUnavailableError(
        `the files could not be copied into the sandbox (exit code ${copy.exitCode})`,
      );
    }
  }

  private async volumeExists(volume: string): Promise<boolean> {
    try {
      await runDocker(['volume', 'inspect', '--format', '{{.Name}}', volume]);
      return true;
    } catch {
      return false;
    }
  }

  private stepArgs(
    scanId: string,
    step: 'install' | 'test',
    volume: string,
    script: string,
    network: string,
    env: Readonly<Record<string, string>>,
    envFile?: string,
  ): string[] {
    return containerArgs({
      name: `ts-coverage-${step}-${scanId}`,
      image: this.options.image,
      volume,
      network,
      user: hostUser(),
      script,
      env,
      envFile,
      label: this.label,
    });
  }

  private async openEgress(network: string): Promise<void> {
    try {
      await this.steps.docker(egressNetworkArgs(network, this.label));
      await this.steps.docker(
        egressProxyArgs({
          name: network,
          image: this.options.image,
          user: hostUser(),
          label: this.label,
          allowedHosts: this.options.registryHosts ?? DEFAULT_REGISTRY_HOSTS,
        }),
      );
      await this.steps.docker(['network', 'connect', '--alias', EGRESS_ALIAS, network, network]);
      await this.steps.docker(['start', network]);
    } catch (error) {
      await this.closeEgress(network);
      throw error;
    }
  }

  private async closeEgress(network: string): Promise<void> {
    for (const args of [
      ['rm', '--force', network],
      ['network', 'rm', network],
    ]) {
      await runDocker(args).catch((error: unknown) =>
        this.logger.warn('Could not remove an install proxy resource', {
          resource: args[0] === 'rm' ? 'proxy' : 'network',
          reason: dockerFailureReason(error),
        }),
      );
    }
  }

  private repoDir(workspaceId: string): string {
    return path.join(this.workspacesRoot, checkedId(workspaceId), 'repo');
  }

  private runContainer(
    scanId: string,
    step: SandboxStep,
    createArgs: readonly string[],
    signal: AbortSignal,
    afterCreate?: StepRun['afterCreate'],
  ): Promise<ContainerResult> {
    return this.steps.run({
      id: scanId,
      step,
      createArgs,
      signal,
      afterCreate,
      timeoutMs: this.options.timeoutMinutes * 60_000,
      timeoutError: () => new ScanTimedOutError(step, this.options.timeoutMinutes),
    });
  }
}

const MAX_LOCKFILE_BYTES = 16 * 1024 * 1024;

export function readLockfile(stdout: string, lockfile: string | null): InstallResult['lockfile'] {
  const encoded = extractBetween(stdout, LOCKFILE_BEGIN, LOCKFILE_END)?.trim();
  if (!lockfile || !encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new SandboxUnavailableError('the updated lockfile could not be read');
  }
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length === 0 || bytes.length > MAX_LOCKFILE_BYTES) {
    throw new SandboxUnavailableError('the updated lockfile is empty or larger than 16 MB');
  }
  try {
    return { path: lockfile, content: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    throw new SandboxUnavailableError('the updated lockfile is not UTF-8 text');
  }
}

export async function filesInSource(
  files: readonly FileCoverage[],
  sourceDir: string,
): Promise<FileCoverage[]> {
  const kept: FileCoverage[] = [];
  for (const file of files) {
    const stat = await fs.lstat(path.join(sourceDir, ...file.path.split('/'))).catch(() => null);
    if (stat?.isFile()) kept.push(file);
  }
  return kept;
}

function ids(output: string): string[] {
  return output.split('\n').filter((id) => /^[0-9a-f]+$/.test(id));
}

function names(output: string): string[] {
  return output
    .split('\n')
    .filter((name) => /^ts-coverage-(?:ai-|egress-|prepared-)?[0-9a-f-]{36}$/.test(name));
}

export function containerArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly volume: string;
  readonly network: string;
  readonly user: string;
  readonly script: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly envFile?: string;
  readonly label: string;
}): string[] {
  return [
    'create',
    '--rm',
    '--init',
    '--name',
    options.name,
    '--label',
    options.label,
    '--network',
    options.network,
    '--user',
    options.user,
    '--read-only',
    '--tmpfs',
    '/tmp:rw,exec,nosuid,size=1g',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '512',
    '--memory',
    '2g',
    '--cpus',
    '2',
    '--mount',
    `type=volume,source=${options.volume},target=/work`,
    '--workdir',
    '/work',
    '--env',
    'HOME=/tmp',
    '--env',
    'CI=true',
    '--env',
    'npm_config_cache=/tmp/.npm',
    ...Object.entries(options.env ?? {}).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
    ...(options.envFile ? ['--env-file', options.envFile] : []),
    options.image,
    'sh',
    '-c',
    options.script,
  ];
}

export function preparedVolumeName(key: string): string {
  return `ts-coverage-prepared-${checkedId(key)}`;
}

const COPY_CAPABILITIES = [
  '--cap-add',
  'CHOWN',
  '--cap-add',
  'DAC_OVERRIDE',
  '--cap-add',
  'FOWNER',
];

function rootCopyArgs(name: string, label: string, mounts: readonly string[]): string[] {
  return [
    'create',
    '--rm',
    '--name',
    name,
    '--label',
    label,
    '--network',
    'none',
    '--user',
    '0:0',
    '--read-only',
    '--cap-drop',
    'ALL',
    ...COPY_CAPABILITIES,
    '--security-opt',
    'no-new-privileges',
    ...mounts.flatMap((mount) => ['--mount', mount]),
  ];
}

export function volumeCopyArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly from: string;
  readonly to: string;
  readonly owner: string;
  readonly label: string;
}): string[] {
  return [
    ...rootCopyArgs(options.name, options.label, [
      `type=volume,source=${options.from},target=/from,readonly`,
      `type=volume,source=${options.to},target=/to`,
    ]),
    options.image,
    'sh',
    '-c',
    `cp -a /from/. /to/ && chown ${options.owner} /to`,
  ];
}

export function overlayCopyArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly overlay: string;
  readonly volume: string;
  readonly owner: string;
  readonly label: string;
}): string[] {
  return [
    ...rootCopyArgs(options.name, options.label, [
      `type=bind,source=${options.overlay},target=/overlay,readonly`,
      `type=volume,source=${options.volume},target=/work`,
    ]),
    options.image,
    'sh',
    '-c',
    `cp -R /overlay/. /work/ && cd /overlay && find . -mindepth 1 | (cd /work && xargs chown ${options.owner})`,
  ];
}

export function copyContainerArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly source: string;
  readonly overlay?: string;
  readonly volume: string;
  readonly owner: string;
  readonly label: string;
  readonly afterCopy?: string;
}): string[] {
  return [
    'create',
    '--rm',
    '--name',
    options.name,
    '--label',
    options.label,
    '--network',
    'none',
    '--user',
    '0:0',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--cap-add',
    'CHOWN',
    '--cap-add',
    'DAC_OVERRIDE',
    '--cap-add',
    'FOWNER',
    '--security-opt',
    'no-new-privileges',
    '--mount',
    `type=bind,source=${options.source},target=/src,readonly`,
    ...(options.overlay
      ? ['--mount', `type=bind,source=${options.overlay},target=/overlay,readonly`]
      : []),
    '--mount',
    `type=volume,source=${options.volume},target=/work`,
    options.image,
    'sh',
    '-c',
    [
      'cp -R /src/. /work/',
      ...(options.overlay ? ['cp -R /overlay/. /work/'] : []),
      ...(options.afterCopy ? [options.afterCopy] : []),
      `chown -R ${options.owner} /work`,
    ].join(' && '),
  ];
}
