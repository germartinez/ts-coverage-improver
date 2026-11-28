import * as path from 'node:path';
import { z } from 'zod';
import { DEFAULT_COVERAGE_THRESHOLD } from '../../domain/coverage/coverage-policy.js';
import { DEFAULT_REGISTRY_HOSTS } from '../sandbox/egress-proxy.js';

export const DEFAULT_SANDBOX_IMAGE =
  'node:24-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];
const CONFIGURABLE_LOG_LEVELS = ['error', 'warn', 'log', 'debug', 'verbose'] as const;
export type MinLogLevel = (typeof CONFIGURABLE_LOG_LEVELS)[number];
export type LogFormat = 'json' | 'pretty';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(CONFIGURABLE_LOG_LEVELS).default('log'),
  LOG_FORMAT: z.enum(['json', 'pretty']).optional(),
  CORS_ORIGIN: z.url().default('http://localhost:5173'),
  DATA_DIR: z.string().min(1).default('./data'),
  DATABASE_PATH: z.string().min(1).optional(),
  GITHUB_TOKEN: z.string().min(1).optional(),
  WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  SANDBOX_IMAGE: z.string().min(1).default(DEFAULT_SANDBOX_IMAGE),
  SANDBOX_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(60).default(10),
  SANDBOX_REGISTRY_HOSTS: z
    .string()
    .default(DEFAULT_REGISTRY_HOSTS.join(','))
    .transform((value) =>
      value
        .split(',')
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    )
    .pipe(
      z
        .array(z.string().regex(/^(?=.{1,253}$)[a-z0-9-]+(?:\.[a-z0-9-]+)+$/, 'must be host names'))
        .min(1),
    ),
  COVERAGE_THRESHOLD: z.coerce.number().min(0).max(100).default(DEFAULT_COVERAGE_THRESHOLD),
  SECRETS_KEY: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, {
      message: 'must be 32 bytes, base64-encoded (openssl rand -base64 32)',
    })
    .optional(),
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
  readonly dataDir: string;
  readonly databasePath: string;
  readonly workspacesDir: string;
  readonly github: {
    readonly token: string | undefined;
  };
  readonly worker: {
    readonly concurrency: number;
  };
  readonly sandbox: {
    readonly image: string;
    readonly timeoutMinutes: number;
    readonly registryHosts: readonly string[];
  };
  readonly coverage: {
    readonly threshold: number;
  };
  readonly secrets: {
    readonly key: string | undefined;
    readonly keyFile: string;
  };
}

export class ConfigValidationError extends Error {
  constructor(public readonly issues: readonly string[]) {
    super(`Invalid configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'ConfigValidationError';
  }
}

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
    workspacesDir: path.join(dataDir, 'workspaces'),
    github: { token: e.GITHUB_TOKEN },
    worker: { concurrency: e.WORKER_CONCURRENCY },
    sandbox: {
      image: e.SANDBOX_IMAGE,
      timeoutMinutes: e.SANDBOX_TIMEOUT_MINUTES,
      registryHosts: e.SANDBOX_REGISTRY_HOSTS,
    },
    coverage: { threshold: e.COVERAGE_THRESHOLD },
    secrets: { key: e.SECRETS_KEY, keyFile: path.join(dataDir, 'secrets.key') },
  };
}

export function enabledLogLevels(level: MinLogLevel): LogLevel[] {
  return LOG_LEVELS.slice(0, LOG_LEVELS.indexOf(level) + 1);
}
