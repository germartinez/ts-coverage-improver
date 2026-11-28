import { type DynamicModule, Global, Module } from '@nestjs/common';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { APP_CONFIG } from './tokens.js';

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
