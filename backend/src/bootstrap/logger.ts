import { ConsoleLogger } from '@nestjs/common';
import { type AppConfig, enabledLogLevels } from '../infrastructure/config/app-config.js';

/**
 * Keys masked wherever they appear in logged objects and structured params
 * (case-insensitive, any depth). String messages are printed as is, so never
 * interpolate a secret into a message.
 */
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

/** JSON lines to stdout in production (`LOG_FORMAT=json`), readable text otherwise. */
export function createAppLogger(config: Pick<AppConfig, 'logging'>): ConsoleLogger {
  const json = config.logging.format === 'json';
  return new ConsoleLogger({
    json,
    colors: !json,
    logLevels: enabledLogLevels(config.logging.level),
    redact: [...REDACTED_LOG_KEYS],
  });
}
