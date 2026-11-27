import { type DynamicModule, type INestApplication, Module, VersioningType } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { DomainErrorFilter } from '../presentation/http/errors/domain-error.filter.js';
import { AppConfigModule } from './config.module.js';
import { HealthModule } from './health.module.js';
import { PersistenceModule } from './persistence.module.js';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [AppConfigModule.forRoot(config), PersistenceModule, HealthModule],
      providers: [{ provide: APP_FILTER, useClass: DomainErrorFilter }],
    };
  }
}

export const API_PREFIX = 'api';
export const DEFAULT_API_VERSION = '1';

export function configureHttp(app: INestApplication, config: AppConfig): void {
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: DEFAULT_API_VERSION,
  });
  app.enableCors({ origin: config.http.corsOrigin });
  app.enableShutdownHooks();
}
