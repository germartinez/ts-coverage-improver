import { ConsoleLogger } from '@nestjs/common';
import { type AppConfig, enabledLogLevels } from '../infrastructure/config/app-config.js';

export const REDACTED_LOG_KEYS: readonly string[] = [
  'authorization',
  'cookie',
  'set-cookie',
  'password',
  'secret',
  'token',
  'accessToken',
  'refreshToken',
  'apiKey',
  'api_key',
  'githubToken',
  'GITHUB_TOKEN',
  'ANTHROPIC_API_KEY',
];

export function createAppLogger(config: Pick<AppConfig, 'logging'>): ConsoleLogger {
  const json = config.logging.format === 'json';
  return new ConsoleLogger({
    json,
    colors: !json,
    logLevels: enabledLogLevels(config.logging.level),
    redact: [...REDACTED_LOG_KEYS],
  });
}
