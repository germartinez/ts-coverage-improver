import { Controller, Get } from '@nestjs/common';
import type { SettingsResponse } from '@ts-coverage-improver/api-types';
import { GetSettingsUseCase } from '../../../application/settings/get-settings.js';

@Controller('settings')
export class SettingsController {
  constructor(private readonly getSettings: GetSettingsUseCase) {}

  @Get()
  get(): SettingsResponse {
    return this.getSettings.execute();
  }
}
