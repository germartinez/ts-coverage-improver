import { ConflictError, NotFoundError, RuleViolationError } from '../shared/domain-error.js';

export class RepositoryNotFoundError extends NotFoundError {
  readonly code = 'REPOSITORY_NOT_FOUND';

  constructor(id: string) {
    super(`Repository ${id} not found`);
  }
}

export class RepositoryAlreadyRegisteredError extends ConflictError {
  readonly code = 'REPOSITORY_ALREADY_REGISTERED';

  constructor(fullName: string, existingId: string) {
    super(`Repository ${fullName} is already registered`, { existingId });
  }
}

export class RepositoryEmptyError extends RuleViolationError {
  readonly code = 'REPOSITORY_EMPTY';

  constructor(fullName: string) {
    super(`Repository ${fullName} has no commits`);
  }
}

export class InvalidRepositoryNameError extends RuleViolationError {
  readonly code = 'INVALID_REPOSITORY_NAME';

  constructor() {
    super('Expected a GitHub repository as "owner/name" or "https://github.com/owner/name"');
  }
}

export class InvalidCommitShaError extends RuleViolationError {
  readonly code = 'INVALID_COMMIT_SHA';

  constructor(value: string) {
    super(`"${value}" is not a 40-character commit SHA`);
  }
}
