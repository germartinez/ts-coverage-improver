import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  installScript,
  LOCKFILE_BEGIN,
  testScript,
  UNCOVERED_LINES_SCRIPT,
} from './sandbox-scripts.js';
import type { TestSetup, TestTarget } from './test-setup.js';

const jestTarget = (directory: string, configPath: string | null): TestTarget => ({
  directory,
  runner: 'jest',
  configPath,
  coverageProvider: null,
  missingDependency: null,
});

const single: TestSetup = {
  packageManager: 'npm',
  lockfile: 'package-lock.json',
  manifestChanged: false,
  buildCommand: null,
  targets: [jestTarget('.', null)],
};

const workspace: TestSetup = {
  packageManager: 'npm',
  lockfile: null,
  manifestChanged: false,
  buildCommand: 'npm run build --workspaces --if-present',
  targets: [jestTarget('packages/a', null), jestTarget('packages/b', 'jest.unit.js')],
};

describe('vitest test command', () => {
  it('runs Vitest with coverage written where Jest writes it, even when tests fail', () => {
    const script = testScript(
      {
        ...single,
        targets: [
          {
            directory: 'packages/sdk',
            runner: 'vitest',
            configPath: 'vitest.unit.ts',
            coverageProvider: 'istanbul',
            missingDependency: null,
          },
        ],
      },
      'BEGIN',
      'END',
    );

    expect(script).toContain(
      "(cd 'packages/sdk' && PATH=$PWD/node_modules/.bin:$PATH vitest run --config vitest.unit.ts --coverage.enabled=true --coverage.provider=istanbul --coverage.reportOnFailure=true '--coverage.include=**/*.{ts,tsx,mts,cts}' --coverage.reporter=json-summary --coverage.reporter=json --coverage.reportsDirectory=/tmp/coverage/0/coverage --reporter=json --outputFile=/tmp/coverage/0/results.json)",
    );
    expect(script).not.toContain('jest');
  });
});

describe('installScript', () => {
  it('installs from the npm lockfile without lifecycle scripts', () => {
    expect(installScript(single)).toBe('set -e; npm ci --ignore-scripts --no-audit --no-fund');
  });

  it('installs without writing a lockfile when the repository has no npm lockfile', () => {
    expect(installScript(workspace)).toBe(
      'set -e; npm install --ignore-scripts --no-audit --no-fund --no-package-lock',
    );
  });

  it('lets the lockfile follow a package.json the AI changed, and prints it', () => {
    const script = installScript({ ...single, manifestChanged: true });

    expect(script).toMatch(/^set -e; npm install --ignore-scripts --no-audit --no-fund; /);
    expect(script).toContain(`echo '${LOCKFILE_BEGIN}'`);
    expect(script).toContain("'package-lock.json'");
    expect(installScript(single)).not.toContain(LOCKFILE_BEGIN);
    expect(installScript({ ...workspace, manifestChanged: true })).not.toContain(LOCKFILE_BEGIN);
  });

  it.each([
    [
      'pnpm',
      'pnpm-lock.yaml',
      'corepack pnpm install --ignore-scripts --ignore-pnpmfile --store-dir /work/node_modules/.pnpm-store --frozen-lockfile',
    ],
    [
      'pnpm',
      null,
      'corepack pnpm install --ignore-scripts --ignore-pnpmfile --store-dir /work/node_modules/.pnpm-store --no-frozen-lockfile --config.lockfile=false',
    ],
    [
      'yarn-classic',
      'yarn.lock',
      'corepack yarn install --ignore-scripts --non-interactive --no-progress --frozen-lockfile',
    ],
    [
      'yarn-classic',
      null,
      'corepack yarn install --ignore-scripts --non-interactive --no-progress --no-lockfile',
    ],
    ['yarn', 'yarn.lock', 'corepack yarn install --mode=skip-build --immutable'],
  ] as const)(
    'installs a %s repository (lockfile %s) without scripts',
    (manager, lockfile, command) => {
      expect(installScript({ ...single, packageManager: manager, lockfile })).toBe(
        `set -e; ${command}; corepack ${manager === 'pnpm' ? 'pnpm' : 'yarn'} --version > /dev/null`,
      );
    },
  );

  it.each([
    ['pnpm', 'pnpm-lock.yaml', '--no-frozen-lockfile'],
    ['yarn-classic', 'yarn.lock', '--no-progress;'],
    ['yarn', 'yarn.lock', '--no-immutable'],
  ] as const)(
    'lets the %s lockfile follow a changed package.json, and prints it',
    (manager, lockfile, flag) => {
      const script = installScript({
        ...single,
        packageManager: manager,
        lockfile,
        manifestChanged: true,
      });

      expect(script).toContain(flag);
      expect(script).toContain(`'${lockfile}'`);
      expect(script).toContain(`echo '${LOCKFILE_BEGIN}'`);
    },
  );
});

describe('testScript', () => {
  it('puts Corepack wrappers for pnpm and Yarn first on PATH, but not for npm', () => {
    const pnpm = testScript({ ...workspace, packageManager: 'pnpm' }, 'BEGIN', 'END');
    const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'wrappers-')), 'bin');
    const prelude = pnpm.split('; export PATH=')[0]?.replaceAll('/tmp/bin', bin);
    const wrappers = execFileSync('sh', ['-c', `${prelude}; cat ${bin}/pnpm; ls ${bin}`], {
      encoding: 'utf8',
    });
    fs.rmSync(path.dirname(bin), { recursive: true, force: true });

    expect(pnpm).toContain('export PATH=/tmp/bin:/work/node_modules/.bin:$PATH');
    expect(wrappers).toBe('#!/bin/sh\nexec corepack pnpm "$@"\npnpm\npnpx\nyarn\nyarnpkg\n');
    expect(testScript(workspace, 'BEGIN', 'END')).not.toMatch(/corepack|\/tmp\/bin/);
  });

  it('runs a single repository at its root with every TypeScript source measured', () => {
    const script = testScript(single, 'BEGIN', 'END');

    expect(script).toContain("(cd '.' && PATH=$PWD/node_modules/.bin:$PATH jest --ci");
    expect(script).toContain("'--collectCoverageFrom=**/*.{ts,tsx,mts,cts}'");
    expect(script).toContain('--json --outputFile=/tmp/coverage/0/results.json');
    expect(script).not.toContain('--passWithNoTests');
    expect(script).not.toContain('build');
  });

  it('builds workspaces first, then runs Jest in each package folder', () => {
    const script = testScript(workspace, 'BEGIN', 'END');

    const build = script.indexOf('npm run build --workspaces --if-present > /tmp/build.log 2>&1');
    const first = script.indexOf("(cd 'packages/a' &&");
    const second = script.indexOf("(cd 'packages/b' &&");
    expect(build).toBeGreaterThan(-1);
    expect(first).toBeGreaterThan(build);
    expect(second).toBeGreaterThan(first);
    expect(script).toContain('jest --ci --watchAll=false --coverage --config jest.unit.js');
    expect(script).toContain('--coverageDirectory=/tmp/coverage/1/coverage');
    expect(script).not.toContain('vitest');
  });

  it('prints every run between the markers as one JSON document', () => {
    const script = testScript(workspace, 'BEGIN', 'END');

    expect(script).toMatch(
      /echo 'BEGIN'; echo '\{"runs":\['; echo '\{"directory":"packages\/a","summary":'.*echo ',\{"directory":"packages\/b".*echo '\]\}'; echo 'END'$/,
    );
  });
});

describe('uncovered lines', () => {
  it('asks Jest for the Istanbul JSON report and prints its uncovered lines', () => {
    const script = testScript(workspace, 'BEGIN', 'END');

    expect(script).toContain('--coverageReporters=json-summary --coverageReporters=json');
    expect(script).toContain(
      `echo ',"uncovered":'; node -e '${UNCOVERED_LINES_SCRIPT}' /tmp/coverage/1/coverage/coverage-final.json 2>/dev/null || echo null`,
    );
    expect(UNCOVERED_LINES_SCRIPT).not.toContain("'");
  });

  describe('the script', () => {
    let dir: string;

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uncovered-'));
    });

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    const runScript = (content: string | null) => {
      const file = path.join(dir, 'coverage-final.json');
      if (content !== null) fs.writeFileSync(file, content);
      return JSON.parse(
        execFileSync(process.execPath, ['-e', UNCOVERED_LINES_SCRIPT, file], { encoding: 'utf8' }),
      ) as unknown;
    };

    const statement = (line: number) => ({
      start: { line, column: 0 },
      end: { line, column: 5 },
    });

    it('prints, per file, the ranges of lines whose statements never ran', () => {
      const coverage = {
        '/work/src/a.ts': {
          path: '/work/src/a.ts',
          statementMap: {
            0: statement(1),
            1: statement(3),
            2: statement(4),
            3: statement(4),
            4: statement(6),
            5: statement(7),
          },
          s: { 0: 1, 1: 0, 2: 0, 3: 0, 4: 0, 5: 2 },
          inputSourceMap: { sourcesContent: ['secret source text'] },
        },
        '/work/src/b.ts': { statementMap: { 0: statement(2), 1: statement(2) }, s: { 0: 0, 1: 1 } },
      };

      const printed = runScript(JSON.stringify(coverage));

      expect(printed).toEqual({
        '/work/src/a.ts': [
          [3, 4],
          [6, 6],
        ],
        '/work/src/b.ts': [],
      });
      expect(JSON.stringify(printed)).not.toContain('secret');
    });

    it('prints null when the report is missing or not JSON', () => {
      expect(runScript(null)).toBeNull();
      expect(runScript('not json')).toBeNull();
    });
  });
});
