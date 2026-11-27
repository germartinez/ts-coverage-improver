import { ConflictError, RuleViolationError } from '../shared/domain-error.js';

export class RepositoryAlreadyRegisteredError extends ConflictError {
  readonly code = 'REPOSITORY_ALREADY_REGISTERED';

  constructor(fullName: string, existingId: string) {
    super(`Repository ${fullName} is already registered`, { existingId });
  }
}

export class InvalidRepositoryNameError extends RuleViolationError {
  readonly code = 'INVALID_REPOSITORY_NAME';

  constructor() {
    super('Expected a GitHub repository as "owner/name" or "https://github.com/owner/name"');
  }
}
