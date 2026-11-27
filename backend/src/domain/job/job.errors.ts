import { RuleViolationError } from '../shared/domain-error.js';

export class JobTransitionError extends RuleViolationError {
  readonly code = 'JOB_INVALID_TRANSITION';

  constructor(id: string, action: string, status: string) {
    super(`Job ${id} cannot ${action} while ${status}`);
  }
}
