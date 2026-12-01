import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  NoTestRunnerError,
  UnsafeInstallConfigError,
} from '../../domain/coverage/coverage.errors.js';
import {
  detectPackageManager,
  PACKAGE_MANAGER_COMMANDS,
  PACKAGE_MANAGERS,
  type PackageManagerId,
  type PackageManagerProfile,
  type RepoReader,
} from './package-managers/index.js';
import {
  configFromScript,
  runsCommand,
  type Dependencies,
  DETECTION_ORDER,
  type MissingDependency,
  type TestRunnerId,
  type TestRunnerProfile,
  type TestTarget,
} from './test-runners/index.js';

const MAX_MANIFEST_BYTES = 1024 * 1024;
const EXEC_PROTOCOL = /^exec:/;
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;
const MAX_TARGETS = 50;
const SCRIPT_DEPTH = 3;
const SAFE_PATH = /^[\w@.-]+(\/[\w@.-]+)*$/;
const SCRIPT_REFERENCE = new RegExp(
  `(^|[\\s;&|(])(?:${PACKAGE_MANAGER_COMMANDS.join('|')})\\s+(?:run\\s+)?([\\w:.-]+)`,
  'g',
);

export interface SetupFile {
  readonly path: string;
  readonly content: string;
}

export type { TestTarget } from './test-runners/index.js';

export interface TargetPackage {
  readonly directory: string;
  readonly tested: boolean;
  readonly runner: TestRunnerId | null;
  readonly missingDependency: MissingDependency | null;
}

class RepoFiles implements RepoReader {
  private readonly overlay: ReadonlyMap<string, string>;

  constructor(
    readonly root: string,
    overlay: readonly SetupFile[],
  ) {
    this.overlay = new Map(overlay.map((file) => [file.path, file.content]));
  }

  get manifestChanged(): boolean {
    return [...this.overlay.keys()].some((file) => path.posix.basename(file) === 'package.json');
  }

  async read(relative: string): Promise<string | null> {
    const added = this.overlay.get(relative);
    if (added !== undefined) return added.length <= MAX_MANIFEST_BYTES ? added : null;
    return readSmallFile(path.join(this.root, relative));
  }

  async exists(relative: string): Promise<boolean> {
    return this.overlay.has(relative) || isFile(path.join(this.root, relative));
  }

  head(relative: string, bytes: number): Promise<string> {
    return readHead(path.join(this.root, relative), bytes);
  }
}

function inDirectory(directory: string, name: string): string {
  return path.posix.join(directory, name);
}

export type PackageManager = PackageManagerId;

export interface TestSetup {
  readonly packageManager: PackageManager;
  readonly lockfile: string | null;
  readonly manifestChanged: boolean;
  readonly buildCommand: string | null;
  readonly targets: readonly TestTarget[];
}

interface PackageJson {
  readonly name?: unknown;
  readonly packageManager?: unknown;
  readonly dependencies?: Record<string, unknown>;
  readonly devDependencies?: Record<string, unknown>;
  readonly optionalDependencies?: Record<string, unknown>;
  readonly scripts?: Record<string, unknown>;
  readonly workspaces?: unknown;
}

export async function detectTestSetup(
  repoDir: string,
  overlay: readonly SetupFile[] = [],
): Promise<TestSetup> {
  const files = new RepoFiles(repoDir, overlay);
  const root = await readPackageJson(files, '.');
  if (!root) throw new NoTestRunnerError();
  const manager = await detectPackageManager(files, root.packageManager);
  const workspaces = await findWorkspaces(files, root, manager);
  await manager.checkConfig(files, workspaces);
  const manifests: [string, PackageJson][] = [['.', root]];
  for (const directory of workspaces) {
    const manifest = await readPackageJson(files, directory);
    if (manifest) manifests.push([directory, manifest]);
  }
  const dependencies = manifests.map(([, manifest]) => manifest);
  refuseExecVersions(dependencies);
  const lockfile = await lockfileOf(repoDir, manager);

  const targets: TestTarget[] = [];
  for (const [directory, manifest] of manifests) {
    if (targets.length === MAX_TARGETS) break;
    const target = await testTarget(files, directory, manifest, root);
    if (target) targets.push(target);
  }
  if (targets.length === 0) {
    const fallback = rootByDependency(root);
    if (!fallback) throw new NoTestRunnerError();
    targets.push(fallback);
  }

  return {
    packageManager: manager.id,
    lockfile,
    manifestChanged: files.manifestChanged,
    buildCommand: buildCommand(manager, manifests.slice(1)),
    targets,
  };
}

function buildCommand(
  manager: PackageManagerProfile,
  packages: readonly [string, PackageJson][],
): string | null {
  if (packages.length === 0) return null;
  if (manager.workspaceBuild) return manager.workspaceBuild;
  const builds = buildOrder(packages).map(
    (directory) => `(cd '${directory}' && npm run build --if-present)`,
  );
  return `{ ${builds.join('; ')}; }`;
}

function buildOrder(packages: readonly [string, PackageJson][]): string[] {
  const byName = new Map<string, string>();
  for (const [directory, manifest] of packages) {
    if (typeof manifest.name === 'string') byName.set(manifest.name, directory);
  }
  const ordered: string[] = [];
  const visiting = new Set<string>();
  const manifests = new Map(packages);
  const visit = (directory: string) => {
    if (ordered.includes(directory) || visiting.has(directory)) return;
    visiting.add(directory);
    const manifest = manifests.get(directory);
    for (const name of Object.keys(manifest ? allDependenciesOf(manifest) : {})) {
      const dependency = byName.get(name);
      if (dependency !== undefined) visit(dependency);
    }
    ordered.push(directory);
  };
  for (const [directory] of packages) visit(directory);
  return ordered;
}

export function expandScript(scripts: Record<string, unknown> | undefined, name: string): string {
  const expand = (script: string, depth: number): string =>
    depth === 0
      ? script
      : script.replace(SCRIPT_REFERENCE, (match, prefix: string, reference: string) => {
          const referenced = scripts?.[reference];
          return typeof referenced === 'string'
            ? `${prefix}(${expand(referenced, depth - 1)})`
            : match;
        });
  const script = scripts?.[name];
  return typeof script === 'string' ? expand(script, SCRIPT_DEPTH) : '';
}

export function configFromTestScript(script: string, command = 'jest'): string | null {
  return configFromScript(command, script);
}

export async function targetPackage(repoDir: string, targetPath: string): Promise<TargetPackage> {
  const files = new RepoFiles(repoDir, []);
  const root = await readPackageJson(files, '.');
  const manager = root
    ? await detectPackageManager(files, root.packageManager).catch(() => PACKAGE_MANAGERS.npm)
    : PACKAGE_MANAGERS.npm;
  const directories = root ? ['.', ...(await findWorkspaces(files, root, manager))] : ['.'];
  const directory =
    directories
      .filter((candidate) => candidate === '.' || targetPath.startsWith(`${candidate}/`))
      .sort((a, b) => b.length - a.length)[0] ?? '.';
  try {
    const setup = await detectTestSetup(repoDir);
    const target = setup.targets.find((candidate) => candidate.directory === directory);
    return {
      directory,
      tested: target !== undefined,
      runner: target?.runner ?? null,
      missingDependency: target?.missingDependency ?? null,
    };
  } catch {
    return { directory, tested: false, runner: null, missingDependency: null };
  }
}

async function testTarget(
  files: RepoFiles,
  directory: string,
  manifest: PackageJson,
  root: PackageJson,
): Promise<TestTarget | null> {
  const script = expandScript(manifest.scripts, 'test');
  const dependencies = { ...dependenciesOf(root), ...dependenciesOf(manifest) };
  for (const runner of DETECTION_ORDER) {
    if (runsCommand(runner.command, script)) {
      return targetOf(runner, directory, configFromScript(runner.command, script), dependencies);
    }
  }
  for (const runner of DETECTION_ORDER) {
    if (!(runner.command in dependencies)) continue;
    for (const name of runner.configFiles) {
      if (await files.exists(inDirectory(directory, name))) {
        return targetOf(runner, directory, name, dependencies);
      }
    }
  }
  return null;
}

function targetOf(
  runner: TestRunnerProfile,
  directory: string,
  configPath: string | null,
  dependencies: Dependencies,
): TestTarget {
  return {
    directory,
    runner: runner.id,
    configPath,
    coverageProvider: runner.coverageProvider(dependencies),
    missingDependency: runner.missingDependency(dependencies),
  };
}

function refuseExecVersions(manifests: readonly PackageJson[]): void {
  for (const manifest of manifests) {
    if (
      Object.values(allDependenciesOf(manifest)).some(
        (spec) => typeof spec === 'string' && EXEC_PROTOCOL.test(spec),
      )
    ) {
      throw new UnsafeInstallConfigError(
        'a package.json uses "exec:" versions, which run repository code during the install',
      );
    }
  }
}

async function lockfileOf(repoDir: string, manager: PackageManagerProfile): Promise<string | null> {
  for (const name of manager.lockfiles) {
    if (await isFile(path.join(repoDir, name))) return name;
  }
  return null;
}

function rootByDependency(root: PackageJson): TestTarget | null {
  const dependencies = dependenciesOf(root);
  const runner = DETECTION_ORDER.find((candidate) => candidate.command in dependencies);
  return runner ? targetOf(runner, '.', null, dependencies) : null;
}

function dependenciesOf(manifest: PackageJson): Record<string, unknown> {
  return { ...manifest.dependencies, ...manifest.devDependencies };
}

function allDependenciesOf(manifest: PackageJson): Record<string, unknown> {
  const all: Record<string, unknown> = {};
  for (const field of DEPENDENCY_FIELDS) {
    const specs = manifest[field];
    if (typeof specs === 'object' && specs !== null) Object.assign(all, specs);
  }
  return all;
}

async function findWorkspaces(
  files: RepoFiles,
  root: PackageJson,
  manager: PackageManagerProfile,
): Promise<string[]> {
  const patterns = await manager.workspacePatterns(files, root);
  const directories = new Set<string>();
  for (const pattern of patterns) {
    for (const directory of await expandPattern(files.root, pattern)) directories.add(directory);
  }
  return [...directories].sort();
}

async function expandPattern(repoDir: string, pattern: string): Promise<string[]> {
  const clean = pattern.replace(/^\.\//, '').replace(/\/+$/, '');
  if (clean.startsWith('!')) return [];
  const wildcard = /^(.*)\/\*{1,2}$/.exec(clean);
  const parent = wildcard?.[1];
  const candidates =
    parent === undefined
      ? [clean]
      : await fs
          .readdir(path.join(repoDir, parent), { withFileTypes: true })
          .then((entries) =>
            entries
              .filter((entry) => entry.isDirectory())
              .map((entry) => `${parent}/${entry.name}`),
          )
          .catch(() => []);
  const found: string[] = [];
  for (const candidate of candidates) {
    if (!SAFE_PATH.test(candidate) || candidate.split('/').includes('..')) continue;
    if (await isDirectory(path.join(repoDir, candidate))) found.push(candidate);
  }
  return found;
}

async function readPackageJson(files: RepoFiles, directory: string): Promise<PackageJson | null> {
  const text = await files.read(inDirectory(directory, 'package.json'));
  if (!text) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null ? parsed : null;
  } catch {
    return null;
  }
}

async function readHead(file: string, bytes: number): Promise<string> {
  if (!(await isFile(file))) return '';
  const handle = await fs.open(file, 'r');
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(bytes), 0, bytes, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

async function readSmallFile(file: string): Promise<string | null> {
  try {
    const stat = await fs.lstat(file);
    if (!stat.isFile() || stat.size > MAX_MANIFEST_BYTES) return null;
    return await fs.readFile(file, 'utf8');
  } catch {
    return null;
  }
}

async function isDirectory(directory: string): Promise<boolean> {
  try {
    return (await fs.lstat(directory)).isDirectory();
  } catch {
    return false;
  }
}

async function isFile(file: string): Promise<boolean> {
  try {
    return (await fs.lstat(file)).isFile();
  } catch {
    return false;
  }
}
