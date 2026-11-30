import type { CandidateLimits } from '../../domain/improvement/candidate.js';
import * as path from 'node:path';
import { Logger } from '@nestjs/common';
import type {
  TestGenerationRequest,
  TestGenerationResult,
  TestGenerator,
} from '../../application/improvement/test-generator.js';
import {
  SandboxUnavailableError,
  SyncedFilesMissingError,
} from '../../domain/coverage/coverage.errors.js';
import {
  AiBudgetExceededError,
  AiSandboxImageMissingError,
  CandidateRejectedError,
  TestGenerationFailedError,
  TestGenerationTimedOutError,
  UnsafeCandidateError,
} from '../../domain/improvement/improvement.errors.js';
import { copyContainerArgs } from '../sandbox/docker-coverage-runner.js';
import {
  checkedId,
  dockerFailureReason,
  DockerSteps,
  extractBetween,
  hostUser,
  isDirectory,
  removeFolder,
  runDocker,
  sandboxInstance,
  type ContainerResult,
  type OverlayEntry,
  writeEnvFile,
  writeOverlay,
} from '../sandbox/docker-steps.js';
import { type TargetPackage, targetPackage } from '../sandbox/test-setup.js';
import type { GatewayTokens } from './ai-gateway.js';
import {
  EXTRACT_BEGIN,
  EXTRACT_END,
  type Extracted,
  extractScriptArgs,
  parseExtracted,
} from './candidate-extraction.js';
import { generationPrompt, SYSTEM_GUARDRAILS } from './claude-code-prompt.js';
import {
  aiNetworkArgs,
  aiNetworkName,
  RELAY_ALIAS,
  RELAY_URL,
  relayContainerArgs,
} from './ai-network.js';

export interface ClaudeCodeOptions {
  readonly sandboxImage: string;
  readonly sandboxTimeoutMinutes: number;
  readonly aiImage: string;
  readonly model: string;
  readonly effort: string;
  readonly timeoutMinutes: number;
  readonly maxBudgetUsd: number;
  readonly maxTurns: number;
  readonly output: CandidateLimits;
  readonly gatewayHost: string;
  readonly gatewayPort: number;
}

const TOOLS = 'Read,Edit,Write,Glob,Grep';
const REMOVE_AGENT_CONFIG =
  'find /work \\( -name .claude -o -name .mcp.json -o -name CLAUDE.md -o -name CLAUDE.local.md \\) -prune -exec rm -rf {} +';
const RESULT_SUBTYPE = /^[a-z_]{1,40}$/;

interface CliOutcome {
  readonly succeeded: boolean;
  readonly subtype: string | null;
  readonly turns: number | null;
  readonly costUsd: number | null;
}

export class ClaudeCodeTestGenerator implements TestGenerator {
  private readonly logger = new Logger(ClaudeCodeTestGenerator.name);
  private readonly steps = new DockerSteps(this.logger);
  private readonly instance: string;
  private readonly label: string;

  constructor(
    private readonly workspacesRoot: string,
    private readonly options: ClaudeCodeOptions,
    private readonly gateway: GatewayTokens,
  ) {
    ({ instance: this.instance, label: this.label } = sandboxInstance(workspacesRoot));
  }

  async generate(
    request: TestGenerationRequest,
    signal: AbortSignal,
  ): Promise<TestGenerationResult> {
    const id = checkedId(request.improvementId);
    const source = path.join(this.workspacesRoot, checkedId(request.snapshotId), 'repo');
    if (!(await isDirectory(source))) throw new SyncedFilesMissingError();
    await this.requireImage();
    const target = await targetPackage(source, request.targetFile);

    const volume = `ts-coverage-ai-${id}`;
    await this.steps.createVolume(volume, this.label);
    try {
      await this.copy(id, source, volume, request.previous?.files ?? [], signal);
      const { cli, exhausted, token } = await this.runClaude(id, volume, request, target, signal);
      const extracted = await this.extract(id, source, volume, signal);
      if (extracted.tests.some((test) => test.content.includes(token))) {
        throw new UnsafeCandidateError('a test file contains the gateway token');
      }
      if (extracted.tests.length === 0) {
        if (exhausted) throw new AiBudgetExceededError();
        if (!cli.succeeded) throw new TestGenerationFailedError(cli.subtype ?? 'the CLI failed');
      }
      return { files: extracted.tests, discardedChanges: extracted.discarded };
    } finally {
      await this.steps.removeVolume(volume);
    }
  }

  private async requireImage(): Promise<void> {
    try {
      await runDocker(['image', 'inspect', '--format', '{{.Id}}', this.options.aiImage]);
    } catch {
      const unavailable = await this.steps.unavailable();
      if (/could not be created/.test(unavailable.message)) {
        throw new AiSandboxImageMissingError(
          this.options.aiImage,
          'run npm run sandbox:build-ai -w backend',
        );
      }
      throw unavailable;
    }
  }

  private async copy(
    id: string,
    source: string,
    volume: string,
    previous: readonly OverlayEntry[],
    signal: AbortSignal,
  ) {
    const overlay = await writeOverlay(this.instance, previous);
    try {
      await this.copyWith(id, source, overlay, volume, signal);
    } finally {
      await removeFolder(overlay);
    }
  }

  private async copyWith(
    id: string,
    source: string,
    overlay: string | undefined,
    volume: string,
    signal: AbortSignal,
  ) {
    const copy = await this.steps.run({
      id,
      step: 'ai-copy',
      createArgs: copyContainerArgs({
        name: `ts-coverage-copy-${id}`,
        image: this.options.sandboxImage,
        source,
        overlay,
        volume,
        owner: hostUser(),
        label: this.label,
        afterCopy: REMOVE_AGENT_CONFIG,
      }),
      signal,
      timeoutMs: this.options.sandboxTimeoutMinutes * 60_000,
      timeoutError: () => new SandboxUnavailableError('copying the files timed out'),
    });
    if (copy.exitCode !== 0) {
      throw new SandboxUnavailableError(
        `the files could not be copied into the sandbox (exit code ${copy.exitCode})`,
      );
    }
  }

  private async runClaude(
    id: string,
    volume: string,
    request: TestGenerationRequest,
    target: TargetPackage,
    signal: AbortSignal,
  ): Promise<{ cli: CliOutcome; exhausted: boolean; token: string }> {
    const timeoutMs = this.options.timeoutMinutes * 60_000;
    const grant = this.gateway.issue(id, new Date(Date.now() + timeoutMs + 60_000));
    const network = aiNetworkName(id);
    const relay = `ts-coverage-relay-${id}`;
    try {
      await this.openNetwork(network, relay);
      const envFolder = await writeEnvFile(this.instance, { ANTHROPIC_API_KEY: grant.token });
      let result: ContainerResult;
      try {
        result = await this.steps.run({
          id,
          step: 'ai',
          createArgs: aiContainerArgs({
            name: `ts-coverage-ai-${id}`,
            image: this.options.aiImage,
            volume,
            user: hostUser(),
            label: this.label,
            envFile: envFolder?.file ?? '',
            network,
            model: this.options.model,
            effort: this.options.effort,
            maxBudgetUsd: this.options.maxBudgetUsd,
            maxTurns: this.options.maxTurns,
            prompt: generationPrompt(request, target),
          }),
          signal,
          timeoutMs,
          timeoutError: () => new TestGenerationTimedOutError(this.options.timeoutMinutes),
          afterCreate: () => removeFolder(envFolder?.folder),
        });
      } finally {
        await removeFolder(envFolder?.folder);
      }
      const cli = cliOutcome(result);
      const usage = grant.usage();
      this.logger.log('Claude Code finished', {
        improvementId: id,
        exitCode: result.exitCode,
        ...cli,
        gatewayRequests: usage.requests,
        gatewayTokens: usage.tokens,
      });
      return { cli, exhausted: usage.exhausted, token: grant.token };
    } finally {
      grant.revoke();
      await this.closeNetwork(network, relay);
    }
  }

  private async openNetwork(network: string, relay: string): Promise<void> {
    await this.steps.docker(aiNetworkArgs(network, this.label));
    await this.steps.docker(
      relayContainerArgs({
        name: relay,
        image: this.options.aiImage,
        user: hostUser(),
        label: this.label,
        targetHost: this.options.gatewayHost,
        targetPort: this.options.gatewayPort,
      }),
    );
    await this.steps.docker(['network', 'connect', '--alias', RELAY_ALIAS, network, relay]);
    await this.steps.docker(['start', relay]);
  }

  private async closeNetwork(network: string, relay: string): Promise<void> {
    for (const args of [
      ['rm', '--force', relay],
      ['network', 'rm', network],
    ]) {
      await runDocker(args).catch((error: unknown) =>
        this.logger.warn('Could not remove an AI sandbox resource', {
          resource: args[0] === 'rm' ? 'relay' : 'network',
          reason: dockerFailureReason(error),
        }),
      );
    }
  }

  private async extract(
    id: string,
    source: string,
    volume: string,
    signal: AbortSignal,
  ): Promise<Extracted> {
    const result = await this.steps.run({
      id,
      step: 'ai-extract',
      createArgs: extractContainerArgs({
        name: `ts-coverage-extract-${id}`,
        image: this.options.sandboxImage,
        source,
        volume,
        user: hostUser(),
        label: this.label,
        limits: this.options.output,
      }),
      signal,
      timeoutMs: this.options.sandboxTimeoutMinutes * 60_000,
      timeoutError: () => new SandboxUnavailableError('reading the generated tests timed out'),
    });
    const output = extractBetween(result.stdout, EXTRACT_BEGIN, EXTRACT_END);
    if (result.exitCode !== 0 || !output) {
      throw new SandboxUnavailableError(
        `the generated tests could not be read (exit code ${result.exitCode})`,
      );
    }
    try {
      return parseExtracted(output, this.options.output);
    } catch (error) {
      if (error instanceof CandidateRejectedError) throw error;
      throw new SandboxUnavailableError('the generated tests could not be read');
    }
  }
}

export function aiContainerArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly volume: string;
  readonly user: string;
  readonly label: string;
  readonly envFile: string;
  readonly network: string;
  readonly model: string;
  readonly effort: string;
  readonly maxBudgetUsd: number;
  readonly maxTurns: number;
  readonly prompt: string;
}): string[] {
  const env = {
    HOME: '/tmp',
    ANTHROPIC_BASE_URL: RELAY_URL,
    ANTHROPIC_DEFAULT_OPUS_MODEL: options.model,
    ANTHROPIC_DEFAULT_SONNET_MODEL: options.model,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: options.model,
    ANTHROPIC_SMALL_FAST_MODEL: options.model,
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
    DISABLE_TELEMETRY: '1',
    DISABLE_ERROR_REPORTING: '1',
  };
  return [
    'create',
    '--rm',
    '--init',
    '--name',
    options.name,
    '--label',
    options.label,
    '--network',
    options.network,
    '--user',
    options.user,
    '--read-only',
    '--tmpfs',
    '/tmp:rw,exec,nosuid,size=512m',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '256',
    '--memory',
    '2g',
    '--cpus',
    '2',
    '--mount',
    `type=volume,source=${options.volume},target=/work`,
    '--workdir',
    '/work',
    ...Object.entries(env).flatMap(([name, value]) => ['--env', `${name}=${value}`]),
    '--env-file',
    options.envFile,
    options.image,
    'claude',
    '-p',
    options.prompt,
    '--model',
    options.model,
    '--effort',
    options.effort,
    '--output-format',
    'json',
    '--tools',
    TOOLS,
    '--allowedTools',
    TOOLS,
    '--permission-mode',
    'dontAsk',
    '--strict-mcp-config',
    '--setting-sources',
    'user',
    '--no-session-persistence',
    '--disable-slash-commands',
    '--max-budget-usd',
    String(options.maxBudgetUsd),
    '--max-turns',
    String(options.maxTurns),
    '--append-system-prompt',
    SYSTEM_GUARDRAILS,
  ];
}

export function extractContainerArgs(options: {
  readonly name: string;
  readonly image: string;
  readonly source: string;
  readonly volume: string;
  readonly user: string;
  readonly label: string;
  readonly limits: CandidateLimits;
}): string[] {
  return [
    'create',
    '--rm',
    '--name',
    options.name,
    '--label',
    options.label,
    '--network',
    'none',
    '--user',
    options.user,
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    '64',
    '--memory',
    '1g',
    '--mount',
    `type=bind,source=${options.source},target=/src,readonly`,
    '--mount',
    `type=volume,source=${options.volume},target=/work,readonly`,
    '--workdir',
    '/',
    options.image,
    ...extractScriptArgs(options.limits),
  ];
}

export function cliOutcome(result: ContainerResult): CliOutcome {
  let parsed: Record<string, unknown> = {};
  try {
    const value: unknown = JSON.parse(result.stdout.trim());
    if (typeof value === 'object' && value !== null) parsed = value as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  const subtype =
    typeof parsed.subtype === 'string' && RESULT_SUBTYPE.test(parsed.subtype)
      ? parsed.subtype
      : null;
  const turns = Number.isSafeInteger(parsed.num_turns) ? (parsed.num_turns as number) : null;
  const cost =
    typeof parsed.total_cost_usd === 'number' && Number.isFinite(parsed.total_cost_usd)
      ? parsed.total_cost_usd
      : null;
  return {
    succeeded: result.exitCode === 0 && parsed.is_error === false,
    subtype,
    turns,
    costUsd: cost,
  };
}
