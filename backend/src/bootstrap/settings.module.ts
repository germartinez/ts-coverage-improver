import { Module } from '@nestjs/common';
import { GetSettingsUseCase } from '../application/settings/get-settings.js';
import { CoveragePolicy } from '../domain/coverage/coverage-policy.js';
import { Percentage } from '../domain/coverage/coverage.js';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { SettingsController } from '../presentation/http/settings/settings.controller.js';
import { APP_CONFIG } from './tokens.js';

@Module({
  controllers: [SettingsController],
  providers: [
    {
      provide: GetSettingsUseCase,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) =>
        new GetSettingsUseCase(new CoveragePolicy(Percentage.of(config.coverage.threshold))),
    },
  ],
})
export class SettingsModule {}
