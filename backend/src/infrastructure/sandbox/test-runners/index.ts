import { jest } from './jest.js';
import type { TestRunnerId, TestRunnerProfile } from './test-runner.js';
import { vitest } from './vitest.js';

export type {
  Dependencies,
  MissingDependency,
  TestRunnerId,
  TestRunnerProfile,
  TestTarget,
} from './test-runner.js';
export { configFromScript, runsCommand } from './test-runner.js';

export const TEST_RUNNERS: Readonly<Record<TestRunnerId, TestRunnerProfile>> = { jest, vitest };

export const DETECTION_ORDER: readonly TestRunnerProfile[] = [vitest, jest];
