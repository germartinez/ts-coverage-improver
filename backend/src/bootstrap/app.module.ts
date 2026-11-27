import { type DynamicModule, type INestApplication, Module, VersioningType } from '@nestjs/common';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { AppConfigModule } from './config.module.js';
import { HealthModule } from './health.module.js';
import { PersistenceModule } from './persistence.module.js';

/**
 * Composition root. The configuration is parsed once in `main.ts` (or by a test)
 * and handed in explicitly, so no module reads `process.env` directly.
 */
@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [AppConfigModule.forRoot(config), PersistenceModule, HealthModule],
    };
  }
}

/** All routes are served under `/api/v<version>`; controllers default to v1. */
export const API_PREFIX = 'api';
export const DEFAULT_API_VERSION = '1';

/** HTTP-level setup shared by `main.ts` and integration tests. */
export function configureHttp(app: INestApplication, config: AppConfig): void {
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: DEFAULT_API_VERSION,
  });
  app.enableCors({ origin: config.http.corsOrigin });
  app.enableShutdownHooks();
}
