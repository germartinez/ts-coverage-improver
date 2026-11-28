import { NotFoundError, RuleViolationError } from '../shared/domain-error.js';

export class InvalidTestVariableError extends RuleViolationError {
  readonly code = 'INVALID_TEST_VARIABLE';

  constructor(reason: string) {
    super(`Invalid test variable: ${reason}`);
  }
}

export class TestVariableIsCredentialError extends RuleViolationError {
  readonly code = 'TEST_VARIABLE_IS_CREDENTIAL';

  constructor() {
    super('A test variable cannot hold the server’s own GitHub token');
  }
}

export class TooManyTestVariablesError extends RuleViolationError {
  readonly code = 'TOO_MANY_TEST_VARIABLES';

  constructor(max: number) {
    super(`A repository can have at most ${max} test variables`);
  }
}

export class TestVariableNotFoundError extends NotFoundError {
  readonly code = 'TEST_VARIABLE_NOT_FOUND';

  constructor(name: string) {
    super(`Test variable ${name} was not found`);
  }
}
