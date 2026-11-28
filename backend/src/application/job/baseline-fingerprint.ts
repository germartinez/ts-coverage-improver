import type { CoverageRunner } from '../coverage/coverage-runner.js';
import type { TestEnvironment } from '../repository/test-variable.store.js';

export function baselineFingerprint(runner: CoverageRunner, environment: TestEnvironment): string {
  return `${runner.fingerprint}|${environment.fingerprint}`;
}
