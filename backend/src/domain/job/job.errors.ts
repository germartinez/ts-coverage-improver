import { ConflictError, RuleViolationError } from '../shared/domain-error.js';

export class JobAlreadyActiveError extends ConflictError {
  readonly code = 'JOB_ALREADY_ACTIVE';

  constructor(type: string, existingId: string) {
    super(`A ${type} job is already queued or running for this repository`, { existingId });
  }
}

export class ArchiveRejectedError extends RuleViolationError {
  readonly code = 'ARCHIVE_REJECTED';

  constructor(reason: string) {
    super(`Repository archive rejected: ${reason}`);
  }
}

export class JobTransitionError extends RuleViolationError {
  readonly code = 'JOB_INVALID_TRANSITION';

  constructor(id: string, action: string, status: string) {
    super(`Job ${id} cannot ${action} while ${status}`);
  }
}
