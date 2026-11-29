import {
  type DynamicModule,
  type INestApplication,
  Module,
  StandardSchemaValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import helmet from 'helmet';
import type { AppConfig } from '../infrastructure/config/app-config.js';
import { DomainErrorFilter } from '../presentation/http/errors/domain-error.filter.js';
import { AppConfigModule } from './app-config.module.js';
import { HealthModule } from './health.module.js';
import { ImprovementsModule } from './improvements.module.js';
import { PersistenceModule } from './persistence.module.js';
import { RepositoriesModule } from './repositories.module.js';
import { SettingsModule } from './settings.module.js';
import { WorkerModule } from './worker.module.js';

@Module({})
export class AppModule {
  static forRoot(config: AppConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [
        AppConfigModule.forRoot(config),
        PersistenceModule,
        HealthModule,
        RepositoriesModule,
        ImprovementsModule,
        SettingsModule,
        WorkerModule,
      ],
      providers: [
        { provide: APP_FILTER, useClass: DomainErrorFilter },
        { provide: APP_PIPE, useValue: new StandardSchemaValidationPipe() },
      ],
    };
  }
}

export const API_PREFIX = 'api';
export const DEFAULT_API_VERSION = '1';

export function configureHttp(app: INestApplication, config: AppConfig): void {
  app.use(helmet());
  app.setGlobalPrefix(API_PREFIX);
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: DEFAULT_API_VERSION });
  app.enableCors({ origin: config.http.corsOrigin });
  app.enableShutdownHooks();
}
