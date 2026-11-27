import * as path from 'node:path';
import { z } from 'zod';

/** Most severe first. `fatal` is always enabled; it is not a valid minimum. */
const LOG_LEVELS = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
const CONFIGURABLE_LOG_LEVELS = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
export type MinLogLevel = (typeof CONFIGURABLE_LOG_LEVELS)[number];
export type LogFormat = 'json' | 'pretty';

/**
 * Raw environment schema. Every variable is documented in `.env.example`.
 * Variables for later features (GitHub, AI CLI, sandbox) are added together
 * with the code that uses them, so the schema never advertises unused config.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(CONFIGURABLE_LOG_LEVELS).default('log'),
  /** Defaults to `json` when NODE_ENV=production, `pretty` otherwise. */
  LOG_FORMAT: z.enum(['json', 'pretty']).optional(),
  CORS_ORIGIN: z.url().default('http://localhost:5173'),
  DATA_DIR: z.string().min(1).default('./data'),
  DATABASE_PATH: z.string().min(1).optional(),
});

export interface AppConfig {
  readonly nodeEnv: 'development' | 'test' | 'production';
  readonly http: {
    readonly host: string;
    readonly port: number;
    readonly corsOrigin: string;
  };
  readonly logging: {
    readonly level: MinLogLevel;
    readonly format: LogFormat;
  };
  /** Absolute path of the directory holding all runtime data. */
  readonly dataDir: string;
  /** Absolute path of the SQLite database file. */
  readonly databasePath: string;
}

export class ConfigValidationError extends Error {
  constructor(public readonly issues: readonly string[]) {
    super(`Invalid configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigValidationError';
  }
}

/**
 * Parses and validates configuration from an environment-like record.
 * Fails fast with a readable error listing variable names and problems —
 * values are deliberately never echoed, so secrets cannot leak into logs.
 */
export function loadAppConfig(
  env: Readonly<Record<string, string | undefined>>,
  cwd: string = process.cwd(),
): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigValidationError(
      parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`),
    );
  }

  const e = parsed.data;
  const dataDir = path.resolve(cwd, e.DATA_DIR);
  const databasePath = e.DATABASE_PATH
    ? path.resolve(cwd, e.DATABASE_PATH)
    : path.join(dataDir, 'app.sqlite');

  return {
    nodeEnv: e.NODE_ENV,
    http: { host: e.HOST, port: e.PORT, corsOrigin: e.CORS_ORIGIN },
    logging: {
      level: e.LOG_LEVEL,
      format: e.LOG_FORMAT ?? (e.NODE_ENV === 'production' ? 'json' : 'pretty'),
    },
    dataDir,
    databasePath,
  };
}

/** Nest log levels enabled for a configured minimum level (`fatal` always included). */
export function enabledLogLevels(level: MinLogLevel): LogLevel[] {
  return LOG_LEVELS.slice(0, LOG_LEVELS.indexOf(level) + 1);
}
