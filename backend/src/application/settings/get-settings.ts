import type { CoveragePolicy } from '../../domain/coverage/coverage-policy.js';

export interface Settings {
  readonly coverageThreshold: number;
}

export class GetSettingsUseCase {
  constructor(private readonly policy: CoveragePolicy) {}

  execute(): Settings {
    return { coverageThreshold: this.policy.threshold.value };
  }
}
