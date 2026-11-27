import 'reflect-metadata';
import * as fs from 'node:fs';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AppModule, configureHttp } from './bootstrap/app.module.js';
import { createAppLogger } from './bootstrap/logger.js';
import { ConfigValidationError, loadAppConfig } from './infrastructure/config/app-config.js';

async function bootstrap(): Promise<void> {
  // Local development convenience; in other environments variables come from the process.
  if (fs.existsSync('.env')) process.loadEnvFile('.env');

  const config = loadAppConfig(process.env);
  // An explicit adapter: Nest's implicit driver lookup resolves from @nestjs/core's own
  // location and misses a workspace-nested @nestjs/platform-express.
  const app = await NestFactory.create(AppModule.forRoot(config), new ExpressAdapter(), {
    logger: createAppLogger(config),
  });
  configureHttp(app, config);

  await app.listen(config.http.port, config.http.host);
  new Logger('Bootstrap').log(
    `Listening on http://${config.http.host}:${config.http.port}/api/v1 (${config.nodeEnv})`,
  );
}

bootstrap().catch((error: unknown) => {
  if (error instanceof ConfigValidationError) {
    console.error(error.message);
  } else {
    console.error('Fatal startup error', error);
  }
  process.exit(1);
});
