import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Logger } from '@nestjs/common';
import { SandboxUnavailableError } from '../../domain/coverage/coverage.errors.js';

const INSTANCE_LABEL = 'ts-coverage-improver.instance';
const JOB_ID = /^[0-9a-f-]{36}$/;
const DOCKER_COMMAND_TIMEOUT_MS = 60_000;
const VOLUME_REMOVE_ATTEMPTS = 5;
const VOLUME_REMOVE_DELAY_MS = 1_000;
const MAX_OUTPUT_BYTES = 32 * 1024 * 1024;
const ENV_FOLDER_PREFIX = 'ts-coverage-env-';
const OVERLAY_FOLDER_PREFIX = 'ts-coverage-overlay-';
const OVERLAY_SEGMENT = /^[\w@+.-]+$/;
const MAX_OVERLAY_PATH = 512;

export interface ContainerResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly lastLine: string;
}

export interface SandboxInstance {
  readonly instance: string;
  readonly label: string;
}

export function sandboxInstance(workspacesRoot: string): SandboxInstance {
  const instance = createHash('sha256')
    .update(canonicalPath(workspacesRoot))
    .digest('hex')
    .slice(0, 16);
  return { instance, label: `${INSTANCE_LABEL}=${instance}` };
}

export interface StepRun {
  readonly id: string;
  readonly step: string;
  readonly createArgs: readonly string[];
  readonly timeoutMs: number;
  readonly timeoutError: () => Error;
  readonly signal: AbortSignal;
  readonly afterCreate?: () => Promise<void>;
}

export class DockerSteps {
  constructor(private readonly logger: Logger) {}

  async createVolume(volume: string, label: string): Promise<void> {
    await runDocker(['volume', 'rm', '--force', volume]).catch(() => '');
    await this.docker(['volume', 'create', '--label', label, volume]);
  }

  async removeVolume(volume: string): Promise<void> {
    for (let attempt = 1; attempt <= VOLUME_REMOVE_ATTEMPTS; attempt++) {
      try {
        await runDocker(['volume', 'rm', '--force', volume]);
        return;
      } catch (error) {
        if (attempt === VOLUME_REMOVE_ATTEMPTS) {
          this.logger.warn('Could not remove a sandbox volume', {
            volume,
            reason: dockerFailureReason(error),
          });
          return;
        }
        await sleep(VOLUME_REMOVE_DELAY_MS);
      }
    }
  }

  async run(run: StepRun): Promise<ContainerResult> {
    run.signal.throwIfAborted();
    const name = run.createArgs[run.createArgs.indexOf('--name') + 1] ?? '';
    try {
      await runDocker(run.createArgs);
    } catch (error) {
      this.logger.warn('Could not create a sandbox container', {
        id: run.id,
        step: run.step,
        reason: dockerFailureReason(error),
      });
      throw await this.unavailable();
    }
    await run.afterCreate?.();
    return this.attach(run, name);
  }

  async docker(args: readonly string[]): Promise<string> {
    try {
      return await runDocker(args);
    } catch (error) {
      this.logger.warn('A docker command failed', {
        command: args[0],
        reason: dockerFailureReason(error),
      });
      throw await this.unavailable(`the docker ${args[0]} command failed`);
    }
  }

  async unavailable(
    failure = 'the sandbox container could not be created',
  ): Promise<SandboxUnavailableError> {
    try {
      await runDocker(['version', '--format', '{{.Server.Version}}']);
      return new SandboxUnavailableError(failure);
    } catch (error) {
      return new SandboxUnavailableError(
        error instanceof Error && /ENOENT/.test(error.message)
          ? 'the docker command was not found'
          : 'Docker is not running',
      );
    }
  }

  private attach(run: StepRun, name: string): Promise<ContainerResult> {
    const { signal } = run;
    return new Promise<ContainerResult>((resolve, reject) => {
      const child = spawn('docker', ['start', '--attach', name], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const chunks: Buffer[] = [];
      let size = 0;
      let tail = '';
      let settled = false;
      const finish = (outcome: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        void removeContainer(name).then(outcome);
      };
      const timer = setTimeout(() => finish(() => reject(run.timeoutError())), run.timeoutMs);
      const onAbort = () => {
        finish(() =>
          reject(signal.reason instanceof Error ? signal.reason : new Error('Sandbox aborted')),
        );
      };
      signal.addEventListener('abort', onAbort, { once: true });

      child.stdout.on('data', (chunk: Buffer) => {
        if (size + chunk.length <= MAX_OUTPUT_BYTES) chunks.push(chunk);
        size += chunk.length;
        tail = (tail + chunk.toString('utf8')).slice(-2000);
      });
      child.stderr.on('data', (chunk: Buffer) => {
        tail = (tail + chunk.toString('utf8')).slice(-2000);
      });
      child.on('error', () => {
        finish(() =>
          reject(new SandboxUnavailableError('the sandbox container could not be started')),
        );
      });
      child.on('close', (code) => {
        const exitCode = code ?? -1;
        this.logger.log('Sandbox step finished', { id: run.id, step: run.step, exitCode });
        finish(() =>
          resolve({
            exitCode,
            stdout: Buffer.concat(chunks).toString('utf8'),
            lastLine: lastLine(tail),
          }),
        );
      });
    });
  }
}

export function runDocker(args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), DOCKER_COMMAND_TIMEOUT_MS);
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on(
      'data',
      (chunk: Buffer) => (stderr = (stderr + chunk.toString('utf8')).slice(-500)),
    );
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(`docker ${args[0]} exited with ${code}: ${lastLine(stderr)}`));
    });
  });
}

function removeContainer(name: string): Promise<void> {
  return runDocker(['rm', '--force', name]).then(
    () => undefined,
    () => undefined,
  );
}

export function checkedId(id: string): string {
  if (!JOB_ID.test(id)) throw new Error('Invalid job id');
  return id;
}

export function hostUser(): string {
  return `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`;
}

export async function isDirectory(directory: string): Promise<boolean> {
  try {
    return (await fs.lstat(directory)).isDirectory();
  } catch {
    return false;
  }
}

export interface EnvFolder {
  readonly folder: string;
  readonly file: string;
}

export async function writeEnvFile(
  instance: string,
  variables: Readonly<Record<string, string>>,
): Promise<EnvFolder | undefined> {
  const entries = Object.entries(variables);
  if (entries.length === 0) return undefined;
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), `${ENV_FOLDER_PREFIX}${instance}-`));
  const file = path.join(folder, 'test.env');
  try {
    await fs.chmod(folder, 0o700);
    const content = entries.map(([name, value]) => `${name}=${value}\n`).join('');
    await fs.writeFile(file, content, { mode: 0o600, flag: 'wx' });
    return { folder, file };
  } catch (error) {
    await removeFolder(folder);
    throw error;
  }
}

export interface OverlayEntry {
  readonly path: string;
  readonly content: string;
}

export async function writeOverlay(
  instance: string,
  files: readonly OverlayEntry[],
): Promise<string | undefined> {
  if (files.length === 0) return undefined;
  for (const file of files) {
    if (!isOverlayPath(file.path))
      throw new SandboxUnavailableError('a file to add has an unsafe path');
  }
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), `${OVERLAY_FOLDER_PREFIX}${instance}-`));
  try {
    await fs.chmod(folder, 0o700);
    for (const file of files) {
      const target = path.join(folder, ...file.path.split('/'));
      await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
      await fs.writeFile(target, file.content, { mode: 0o600, flag: 'wx' });
    }
    return folder;
  } catch (error) {
    await removeFolder(folder);
    throw error;
  }
}

export function isOverlayPath(relative: string): boolean {
  if (relative.length === 0 || relative.length > MAX_OVERLAY_PATH) return false;
  return relative
    .split('/')
    .every((segment) => segment !== '.' && segment !== '..' && OVERLAY_SEGMENT.test(segment));
}

export async function removeFolder(folder: string | undefined): Promise<void> {
  if (folder) await fs.rm(folder, { recursive: true, force: true });
}

export async function removeStaleTempFolders(instance: string): Promise<number> {
  const pattern = new RegExp(
    `^(?:${ENV_FOLDER_PREFIX}|${OVERLAY_FOLDER_PREFIX})${instance}-[A-Za-z0-9]{6}$`,
  );
  const root = os.tmpdir();
  const uid = process.getuid?.();
  let removed = 0;
  for (const entry of await fs.readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !pattern.test(entry.name)) continue;
    const folder = path.join(root, entry.name);
    const stat = await fs.lstat(folder);
    if (!stat.isDirectory() || (uid !== undefined && stat.uid !== uid)) continue;
    await fs.rm(folder, { recursive: true, force: true });
    removed++;
  }
  return removed;
}

export function extractBetween(output: string, begin: string, end: string): string | undefined {
  const start = output.lastIndexOf(`${begin}\n`);
  if (start === -1) return undefined;
  const from = start + begin.length + 1;
  const stop = output.indexOf(end, from);
  return stop === -1 ? undefined : output.slice(from, stop).trim();
}

const ANSI_SEQUENCE = new RegExp(
  `${String.fromCharCode(27)}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${String.fromCharCode(7)}]*(?:${String.fromCharCode(7)}|${String.fromCharCode(27)}\\\\)|[@-Z\\\\-_])`,
  'g',
);
const UNSAFE_CHARACTERS = /[\p{Cc}\u200B-\u200F\u2028-\u202E\u2066-\u2069\uFEFF]/gu;
const MAX_EXCERPT_LENGTH = 200;

export function dockerFailureReason(error: unknown): string {
  return safeExcerpt(error instanceof Error ? error.message : String(error));
}

export function safeExcerpt(text: string): string {
  return oneLine(text).slice(0, MAX_EXCERPT_LENGTH);
}

export function oneLine(text: string): string {
  return text
    .replace(ANSI_SEQUENCE, '')
    .replace(UNSAFE_CHARACTERS, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function canonicalPath(target: string): string {
  const missing: string[] = [];
  let current = path.resolve(target);
  for (;;) {
    try {
      return path.join(realpathSync(current), ...missing.reverse());
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(target);
      missing.push(path.basename(current));
      current = parent;
    }
  }
}

export function lastLine(output: string): string {
  const lines = output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return (lines.at(-1) ?? 'no output').slice(0, 200);
}
