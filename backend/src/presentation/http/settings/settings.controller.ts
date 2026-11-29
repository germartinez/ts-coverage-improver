import { Controller, Get } from '@nestjs/common';
import type { SettingsResponse } from '@ts-coverage-improver/api-types';
import { CoveragePolicy } from '../../../domain/coverage/coverage-policy.js';

@Controller('settings')
export class SettingsController {
  constructor(private readonly policy: CoveragePolicy) {}

  @Get()
  get(): SettingsResponse {
    return { coverageThreshold: this.policy.threshold.value };
  }
}
