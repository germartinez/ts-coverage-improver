import { ConflictError, NotFoundError, RuleViolationError } from '../shared/domain-error.js';

export class SyncNotFoundError extends NotFoundError {
  readonly code = 'SYNC_NOT_FOUND';

  constructor(repositoryId: string) {
    super(`Repository ${repositoryId} has not been synced yet`);
  }
}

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

export class ArchiveUnreadableError extends ArchiveRejectedError {
  constructor(detail: string) {
    super(`it is not a valid tar.gz archive (${detail})`);
  }
}

export class JobTransitionError extends RuleViolationError {
  readonly code = 'JOB_INVALID_TRANSITION';

  constructor(id: string, action: string, status: string) {
    super(`Job ${id} cannot ${action} while ${status}`);
  }
}

export class JobStageError extends RuleViolationError {
  readonly code = 'JOB_INVALID_STAGE';

  constructor(id: string, type: string, stage: string) {
    super(`Job ${id} is a ${type} job and has no ${stage} stage`);
  }
}

export class JobResultError extends RuleViolationError {
  readonly code = 'JOB_INVALID_RESULT';

  constructor(id: string, type: string) {
    super(
      type === 'sync'
        ? `Sync job ${id} must complete with the synced commit`
        : `Job ${id} is a ${type} job and completes without a sync result`,
    );
  }
}
