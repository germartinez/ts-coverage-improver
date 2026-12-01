export type TestRunnerId = 'jest' | 'vitest';

export type Dependencies = Readonly<Record<string, unknown>>;

export interface MissingDependency {
  readonly name: string;
  readonly version: string;
}

export interface TestTarget {
  readonly directory: string;
  readonly runner: TestRunnerId;
  readonly configPath: string | null;
  readonly coverageProvider: string | null;
  readonly missingDependency: MissingDependency | null;
}

export interface TestRunnerProfile {
  readonly id: TestRunnerId;
  readonly command: string;
  readonly label: string;
  readonly configFiles: readonly string[];
  coverageProvider(dependencies: Dependencies): string | null;
  missingDependency(dependencies: Dependencies): MissingDependency | null;
  testCommand(target: TestTarget, output: string): string;
}

export const COVERAGE_PATTERNS = '**/*.{ts,tsx,mts,cts}';

const BOUNDARY_BEFORE = '(?:^|[\\s;&|(])';

export function runsCommand(command: string, script: string): boolean {
  return new RegExp(`${BOUNDARY_BEFORE}${command}(?=$|[\\s;&|)])`).test(script);
}

export function configFromScript(command: string, script: string): string | null {
  const flag = new RegExp(
    `${BOUNDARY_BEFORE}${command}\\b[^&|;]*?\\s(?:--config|-c)(?:=|\\s+)([\\w./-]+)`,
  );
  const configPath = flag.exec(script)?.[1];
  if (!configPath || configPath.startsWith('/') || configPath.split('/').includes('..')) {
    return null;
  }
  return configPath;
}
