import { type DynamicModule, Global, Module } from '@nestjs/common';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { APP_CONFIG } from './tokens.js';

/**
 * Serves the already-validated configuration as `APP_CONFIG`. Global because
 * configuration is app-wide infrastructure; feature modules stay non-global.
 */
@Global()
@Module({})
export class AppConfigModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppConfigModule,
      providers: [{ provide: APP_CONFIG, useValue: config }],
      exports: [APP_CONFIG],
    };
  }
}
