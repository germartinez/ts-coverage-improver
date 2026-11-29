import * as path from 'node:path';
import { z } from 'zod';
import { DEFAULT_COVERAGE_THRESHOLD } from '../../domain/coverage/coverage-policy.js';
import { DEFAULT_REGISTRY_HOSTS } from '../sandbox/egress-proxy.js';

const AI_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];
export const DEFAULT_AI_IMAGE = 'ts-coverage-ai:2.1.326';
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
  IMPROVEMENT_MIN_GAIN: z.coerce.number().min(0.01).max(100).default(5),
  SECRETS_KEY: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, {
      message: 'must be 32 bytes, base64-encoded (openssl rand -base64 32)',
    })
    .optional(),
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  AI_MODEL: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{0,99}$/, 'must be a model id such as claude-sonnet-5-5')
    .default('claude-sonnet-5-5'),
  AI_EFFORT: z.enum(AI_EFFORTS).default('high'),
  AI_IMAGE: z.string().min(1).default(DEFAULT_AI_IMAGE),
  AI_TIMEOUT_MINUTES: z.coerce.number().int().min(1).max(60).default(20),
  AI_MAX_REQUESTS: z.coerce.number().int().min(1).max(1000).default(100),
  AI_MAX_TOKENS: z.coerce.number().int().min(10_000).max(100_000_000).default(5_000_000),
  AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1024).max(128_000).default(32_000),
  AI_MAX_BUDGET_USD: z.coerce.number().positive().max(100).default(5),
  AI_MAX_TURNS: z.coerce.number().int().min(1).max(500).default(40),
  AI_MAX_OUTPUT_FILES: z.coerce.number().int().min(1).max(50).default(5),
  AI_MAX_OUTPUT_BYTES: z.coerce.number().int().min(1024).max(5_000_000).default(200_000),
  AI_GATEWAY_HOST: z.string().min(1).default('127.0.0.1'),
  AI_GATEWAY_PORT: z.coerce.number().int().min(1).max(65535).default(3101),
  AI_GATEWAY_CONTAINER_HOST: z.string().min(1).default('host.docker.internal'),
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
    readonly minGain: number;
  };
  readonly secrets: {
    readonly key: string | undefined;
    readonly keyFile: string;
  };
  readonly ai: {
    readonly apiKey: string | undefined;
    readonly model: string;
    readonly effort: AiEffort;
    readonly image: string;
    readonly timeoutMinutes: number;
    readonly maxRequests: number;
    readonly maxTokens: number;
    readonly maxOutputTokens: number;
    readonly maxBudgetUsd: number;
    readonly maxTurns: number;
    readonly output: {
      readonly maxFiles: number;
      readonly maxBytes: number;
    };
    readonly gateway: {
      readonly host: string;
      readonly port: number;
      readonly containerHost: string;
    };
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
    coverage: { threshold: e.COVERAGE_THRESHOLD, minGain: e.IMPROVEMENT_MIN_GAIN },
    secrets: { key: e.SECRETS_KEY, keyFile: path.join(dataDir, 'secrets.key') },
    ai: {
      apiKey: e.ANTHROPIC_API_KEY,
      model: e.AI_MODEL,
      effort: e.AI_EFFORT,
      image: e.AI_IMAGE,
      timeoutMinutes: e.AI_TIMEOUT_MINUTES,
      maxRequests: e.AI_MAX_REQUESTS,
      maxTokens: e.AI_MAX_TOKENS,
      maxOutputTokens: e.AI_MAX_OUTPUT_TOKENS,
      maxBudgetUsd: e.AI_MAX_BUDGET_USD,
      maxTurns: e.AI_MAX_TURNS,
      output: { maxFiles: e.AI_MAX_OUTPUT_FILES, maxBytes: e.AI_MAX_OUTPUT_BYTES },
      gateway: {
        host: e.AI_GATEWAY_HOST,
        port: e.AI_GATEWAY_PORT,
        containerHost: e.AI_GATEWAY_CONTAINER_HOST,
      },
    },
  };
}

export function enabledLogLevels(level: MinLogLevel): LogLevel[] {
  return LOG_LEVELS.slice(0, LOG_LEVELS.indexOf(level) + 1);
}
