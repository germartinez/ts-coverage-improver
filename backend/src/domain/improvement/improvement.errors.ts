import { NotFoundError, RuleViolationError } from '../shared/domain-error.js';

export class InvalidImprovementTargetError extends RuleViolationError {
  readonly code = 'INVALID_IMPROVEMENT_TARGET';

  constructor(reason: string) {
    super(`Invalid file to improve: ${reason}`);
  }
}

export class ImprovementNotFoundError extends NotFoundError {
  readonly code = 'IMPROVEMENT_NOT_FOUND';

  constructor(id: string) {
    super(`Improvement ${id} was not found`);
  }
}

export class TargetNotInSnapshotError extends RuleViolationError {
  readonly code = 'TARGET_NOT_FOUND';

  constructor(path: string) {
    super(`${path} is not a file in the synced commit`);
  }
}

export class BaselineFailedError extends RuleViolationError {
  readonly code = 'BASELINE_FAILED';

  constructor(reason: string) {
    super(`The baseline test run could not be measured: ${reason}`);
  }
}

export class TestGenerationUnavailableError extends RuleViolationError {
  readonly code = 'AI_UNAVAILABLE';

  constructor() {
    super('AI test generation is not configured');
  }
}

export class TestGenerationFailedError extends RuleViolationError {
  readonly code = 'AI_FAILED';

  constructor(reason: string) {
    super(`The AI CLI did not finish generating tests: ${reason}`);
  }
}

export class TestGenerationTimedOutError extends RuleViolationError {
  readonly code = 'AI_TIMEOUT';

  constructor(minutes: number) {
    super(`Test generation did not finish within ${minutes} minutes`);
  }
}

export class AiBudgetExceededError extends RuleViolationError {
  readonly code = 'AI_BUDGET_EXCEEDED';

  constructor() {
    super('Test generation used up its request or token budget');
  }
}

export class AiSandboxImageMissingError extends RuleViolationError {
  readonly code = 'AI_IMAGE_MISSING';

  constructor(image: string) {
    super(`The AI sandbox image ${image} is not built; run npm run sandbox:build-ai -w backend`);
  }
}

export class NoTestsGeneratedError extends RuleViolationError {
  readonly code = 'AI_NO_TESTS';

  constructor() {
    super('The AI CLI did not create or change any test file');
  }
}

export abstract class RepairableRejectionError extends RuleViolationError {}

export class CandidateRejectedError extends RepairableRejectionError {
  readonly code = 'PATCH_REJECTED';

  constructor(reason: string) {
    super(`The generated tests were rejected: ${reason}`);
  }
}

export class UnsafeCandidateError extends RuleViolationError {
  readonly code = 'PATCH_REJECTED';

  constructor(reason: string) {
    super(`The generated tests were rejected: ${reason}`);
  }
}

export class NewTestsFailingError extends RepairableRejectionError {
  readonly code = 'NEW_TESTS_FAILING';

  constructor(reason: string) {
    super(`The generated tests failed: ${reason}`);
  }
}

export class NewTestsNotRunError extends RepairableRejectionError {
  readonly code = 'NEW_TESTS_NOT_RUN';

  constructor(reason: string) {
    super(`The generated tests did not run: ${reason}`);
  }
}

export class NoCoverageGainError extends RepairableRejectionError {
  readonly code = 'NO_COVERAGE_GAIN';

  constructor(reason: string) {
    super(`The generated tests did not improve coverage enough: ${reason}`);
  }
}

export class RegressionError extends RepairableRejectionError {
  readonly code = 'REGRESSION';

  constructor(reason: string) {
    super(`The generated tests caused a regression: ${reason}`);
  }
}

export class SetupFailedError extends RepairableRejectionError {
  readonly code = 'SETUP_FAILED';

  constructor(reason: string) {
    super(`The test setup did not work: ${reason}`);
  }
}

export class ValidationFailedError extends RuleViolationError {
  readonly code = 'VALIDATION_FAILED';

  constructor(reason: string) {
    super(`The generated tests could not be validated: ${reason}`);
  }
}

export class PublishUnavailableError extends RuleViolationError {
  readonly code = 'PUBLISH_UNAVAILABLE';

  constructor() {
    super('Opening pull requests needs GITHUB_TOKEN with write access to the repository');
  }
}

export class PublishForbiddenError extends RuleViolationError {
  readonly code = 'PUBLISH_FORBIDDEN';

  constructor(repository: string) {
    super(
      `GITHUB_TOKEN cannot create branches or pull requests in ${repository}: a classic token needs the public_repo or repo scope, a fine-grained token Contents and Pull requests write access`,
    );
  }
}

export class PublishFailedError extends RuleViolationError {
  readonly code = 'PUBLISH_FAILED';

  constructor(reason: string) {
    super(`The pull request could not be opened: ${reason}`);
  }
}

export class InvalidPullRequestError extends RuleViolationError {
  readonly code = 'INVALID_PULL_REQUEST';

  constructor(reason: string) {
    super(`Invalid pull request: ${reason}`);
  }
}

export class ImprovementTransitionError extends RuleViolationError {
  readonly code = 'IMPROVEMENT_INVALID_TRANSITION';

  constructor(id: string, problem: string) {
    super(`Improvement ${id} ${problem}`);
  }
}
