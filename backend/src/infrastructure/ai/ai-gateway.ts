import { createHash, randomBytes } from 'node:crypto';
import * as http from 'node:http';
import { once } from 'node:events';
import Anthropic from '@anthropic-ai/sdk';
import { Logger } from '@nestjs/common';

export interface AiGatewayOptions {
  readonly host: string;
  readonly port: number;
  readonly model: string;
  readonly maxRequests: number;
  readonly maxTokens: number;
  readonly maxOutputTokens: number;
}

export interface GatewayUsage {
  readonly requests: number;
  readonly tokens: number;
  readonly exhausted: boolean;
}

export interface GatewayGrant {
  readonly token: string;
  usage(): GatewayUsage;
  revoke(): void;
}

export interface GatewayTokens {
  issue(jobId: string, expiresAt: Date): GatewayGrant;
}

interface GrantState {
  readonly jobId: string;
  readonly expiresAt: number;
  requests: number;
  counts: number;
  tokens: number;
  inFlight: number;
  exhausted: boolean;
  revoked: boolean;
}

type Route = 'messages' | 'count_tokens';

const ROUTES: Readonly<Record<string, Route>> = {
  '/v1/messages': 'messages',
  '/v1/messages/count_tokens': 'count_tokens',
};
const TOKEN_PREFIX = 'tcig_';
const MAX_BODY_BYTES = 32 * 1024 * 1024;
const MAX_JSON_RESPONSE_BYTES = 32 * 1024 * 1024;
const VERSION = /^\d{4}-\d{2}-\d{2}$/;
const BETAS = /^[a-z0-9-]{1,100}(?:,\s*[a-z0-9-]{1,100}){0,30}$/;
const SERVER_FEATURE_BETA =
  /^(?:code-execution|mcp-client|files-api|web-fetch|web-search|computer-use|skills|container)/;
const MAX_IN_FLIGHT = 2;
const FORWARDED_RESPONSE_HEADERS = ['content-type', 'request-id', 'retry-after'];
const DEFAULT_VERSION = '2023-06-01';

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export function anthropicUpstream(apiKey: string): Anthropic {
  return new Anthropic({
    apiKey,
    authToken: null,
    baseURL: 'https://api.anthropic.com',
    maxRetries: 0,
    timeout: 10 * 60_000,
    logLevel: 'off',
  });
}

export class AiGateway implements GatewayTokens {
  private readonly logger = new Logger(AiGateway.name);
  private readonly grants = new Map<string, GrantState>();
  private server: http.Server | undefined;

  constructor(
    private readonly options: AiGatewayOptions,
    private readonly upstream: Anthropic,
  ) {}

  async start(): Promise<number> {
    const server = http.createServer((req, res) => {
      this.handle(req, res).catch((error: unknown) => {
        this.logger.error('AI gateway request failed', { error: String(error) });
        if (!res.headersSent) sendError(res, 500, 'api_error', 'The gateway failed');
        else res.destroy();
      });
    });
    server.listen(this.options.port, this.options.host);
    await once(server, 'listening');
    this.server = server;
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : this.options.port;
    this.logger.log('AI gateway listening', { host: this.options.host, port });
    return port;
  }

  async stop(): Promise<void> {
    for (const grant of this.grants.values()) grant.revoked = true;
    this.grants.clear();
    const server = this.server;
    if (!server) return;
    this.server = undefined;
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  issue(jobId: string, expiresAt: Date): GatewayGrant {
    const token = `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
    const key = hash(token);
    const state: GrantState = {
      jobId,
      expiresAt: expiresAt.getTime(),
      requests: 0,
      counts: 0,
      tokens: 0,
      inFlight: 0,
      exhausted: false,
      revoked: false,
    };
    this.grants.set(key, state);
    return {
      token,
      usage: () => ({
        requests: state.requests,
        tokens: state.tokens,
        exhausted: state.exhausted,
      }),
      revoke: () => {
        state.revoked = true;
        this.grants.delete(key);
      },
    };
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const url = new URL(req.url ?? '/', 'http://gateway');
    const route = ROUTES[url.pathname];
    if (req.method !== 'POST' || !route) {
      this.refuse('unknown route', { method: safeToken(req.method), path: safePath(url.pathname) });
      return sendError(res, 404, 'not_found_error', 'Not found');
    }

    const grant = this.authenticate(req);
    if (!grant) {
      this.refuse('unauthenticated', { route });
      return sendError(res, 401, 'authentication_error', 'Invalid or expired gateway token');
    }
    const spent =
      route === 'messages'
        ? grant.requests >= this.options.maxRequests || grant.tokens >= this.options.maxTokens
        : grant.counts >= this.options.maxRequests;
    if (spent) {
      if (route === 'messages') grant.exhausted = true;
      this.refuse('budget exhausted', { jobId: grant.jobId, route, ...usageOf(grant) });
      return sendError(res, 403, 'permission_error', 'The job used up its AI budget');
    }
    if (grant.inFlight >= MAX_IN_FLIGHT) {
      this.refuse('too many requests in flight', { jobId: grant.jobId, route });
      return sendError(res, 429, 'rate_limit_error', 'Too many requests at once for this job');
    }
    if (route === 'messages') grant.requests += 1;
    else grant.counts += 1;
    grant.inFlight += 1;
    try {
      await this.forward(req, res, route, grant);
    } finally {
      grant.inFlight -= 1;
    }
  }

  private async forward(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    route: Route,
    grant: GrantState,
  ): Promise<void> {
    const body = await readJson(req);
    if (body === undefined) {
      return sendError(res, 400, 'invalid_request_error', 'The body must be a JSON object');
    }
    if (body === 'too large') {
      return sendError(res, 413, 'request_too_large', 'The request is too large');
    }
    if (body.model !== this.options.model) {
      this.refuse('model not allowed', { jobId: grant.jobId, model: safeToken(body.model) });
      return sendError(res, 400, 'invalid_request_error', 'This model is not allowed');
    }
    const stripped = sanitize(body, route === 'messages' ? this.options.maxOutputTokens : null);

    const abort = new AbortController();
    res.on('close', () => {
      if (!res.writableFinished) abort.abort();
    });
    const options = { headers: forwardedHeaders(req), signal: abort.signal };

    let upstream: Response;
    try {
      upstream =
        route === 'messages'
          ? await this.upstream.beta.messages
              .create(body as unknown as Anthropic.Beta.Messages.MessageCreateParams, options)
              .asResponse()
          : await this.upstream.beta.messages
              .countTokens(
                body as unknown as Anthropic.Beta.Messages.MessageCountTokensParams,
                options,
              )
              .asResponse();
    } catch (error) {
      if (abort.signal.aborted) return;
      return this.relayError(res, error, grant);
    }

    const meter = new UsageMeter(upstream.headers.get('content-type') ?? '');
    res.writeHead(upstream.status, pickHeaders(upstream.headers));
    try {
      if (upstream.body) {
        for await (const chunk of upstream.body as AsyncIterable<Uint8Array>) {
          meter.feed(chunk);
          if (!res.write(chunk)) await once(res, 'drain');
        }
      }
      res.end();
    } finally {
      if (route === 'messages') grant.tokens += meter.total();
    }
    this.logger.log('AI gateway request', {
      jobId: grant.jobId,
      route,
      status: upstream.status,
      strippedTools: stripped,
      ...usageOf(grant),
    });
  }

  private authenticate(req: http.IncomingMessage): GrantState | undefined {
    const apiKey = req.headers['x-api-key'];
    const bearer = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    const token = (typeof apiKey === 'string' && apiKey) || bearer;
    if (!token?.startsWith(TOKEN_PREFIX)) return undefined;
    const grant = this.grants.get(hash(token));
    if (!grant || grant.revoked || Date.now() > grant.expiresAt) return undefined;
    return grant;
  }

  private relayError(res: http.ServerResponse, error: unknown, grant: GrantState): void {
    if (error instanceof Anthropic.APIError && typeof error.status === 'number') {
      this.logger.warn('Anthropic API refused a gateway request', {
        jobId: grant.jobId,
        status: error.status,
      });
      const upstreamHeaders = error.headers as Headers | undefined;
      const headers = upstreamHeaders ? pickHeaders(upstreamHeaders) : {};
      const body = isObject(error.error)
        ? error.error
        : { type: 'error', error: { type: 'api_error', message: 'Upstream error' } };
      res.writeHead(error.status, { ...headers, 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
      return;
    }
    this.logger.warn('Anthropic API could not be reached', { jobId: grant.jobId });
    sendError(res, 502, 'api_error', 'The Anthropic API could not be reached');
  }

  private refuse(reason: string, details: Readonly<Record<string, unknown>>): void {
    this.logger.warn('AI gateway refused a request', { reason, ...details });
  }
}

export class UsageMeter {
  private readonly decoder = new TextDecoder();
  private readonly streamed: boolean;
  private pending = '';
  private bytes = 0;
  private readonly usage = { input: 0, cacheCreation: 0, cacheRead: 0, output: 0 };

  constructor(contentType: string) {
    this.streamed = contentType.startsWith('text/event-stream');
  }

  feed(chunk: Uint8Array): void {
    this.bytes += chunk.length;
    if (!this.streamed && this.bytes > MAX_JSON_RESPONSE_BYTES) return;
    this.pending += this.decoder.decode(chunk, { stream: true });
    if (!this.streamed) return;
    const lines = this.pending.split('\n');
    this.pending = lines.pop() ?? '';
    for (const line of lines) this.line(line);
  }

  total(): number {
    if (this.streamed) this.line(this.pending);
    else this.json(this.pending);
    this.pending = '';
    const { input, cacheCreation, cacheRead, output } = this.usage;
    return input + cacheCreation + cacheRead + output;
  }

  private line(line: string): void {
    if (!line.startsWith('data:')) return;
    this.json(line.slice('data:'.length));
  }

  private json(text: string): void {
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      return;
    }
    if (!isObject(event)) return;
    this.record(event.usage);
    if (isObject(event.message)) this.record(event.message.usage);
  }

  private record(usage: unknown): void {
    if (!isObject(usage)) return;
    const take = (value: unknown, current: number) =>
      typeof value === 'number' && Number.isSafeInteger(value) && value > current ? value : current;
    this.usage.input = take(usage.input_tokens, this.usage.input);
    this.usage.cacheCreation = take(usage.cache_creation_input_tokens, this.usage.cacheCreation);
    this.usage.cacheRead = take(usage.cache_read_input_tokens, this.usage.cacheRead);
    this.usage.output = take(usage.output_tokens, this.usage.output);
  }
}

function sanitize(body: Record<string, unknown>, maxOutputTokens: number | null): number {
  delete body.mcp_servers;
  delete body.container;
  let stripped = 0;
  if (Array.isArray(body.tools)) {
    const tools = body.tools as unknown[];
    const kept = tools.filter(
      (tool) => isObject(tool) && (tool.type === undefined || tool.type === 'custom'),
    );
    stripped = tools.length - kept.length;
    body.tools = kept;
  }
  if (
    maxOutputTokens !== null &&
    typeof body.max_tokens === 'number' &&
    body.max_tokens > maxOutputTokens
  ) {
    body.max_tokens = maxOutputTokens;
  }
  return stripped;
}

function forwardedHeaders(req: http.IncomingMessage): Record<string, string> {
  const version = req.headers['anthropic-version'];
  const betas = req.headers['anthropic-beta'];
  return {
    'anthropic-version':
      typeof version === 'string' && VERSION.test(version) ? version : DEFAULT_VERSION,
    ...(typeof betas === 'string' && BETAS.test(betas) ? allowedBetas(betas) : {}),
  };
}

function allowedBetas(betas: string): Record<string, string> {
  const kept = betas
    .split(',')
    .map((beta) => beta.trim())
    .filter((beta) => !SERVER_FEATURE_BETA.test(beta));
  return kept.length > 0 ? { 'anthropic-beta': kept.join(',') } : {};
}

function pickHeaders(headers: Headers): Record<string, string> {
  const picked: Record<string, string> = {};
  for (const name of FORWARDED_RESPONSE_HEADERS) {
    const value = headers.get(name);
    if (value !== null) picked[name] = value;
  }
  return picked;
}

async function readJson(
  req: http.IncomingMessage,
): Promise<Record<string, unknown> | undefined | 'too large'> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return 'too large';
    chunks.push(chunk);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    return isObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function sendError(res: http.ServerResponse, status: number, type: string, message: string) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ type: 'error', error: { type, message } }));
}

function usageOf(grant: GrantState) {
  return { requests: grant.requests, tokens: grant.tokens };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeToken(value: unknown): string {
  return typeof value === 'string' ? value.replace(/[^\w.:-]/g, '?').slice(0, 64) : typeof value;
}

function safePath(value: string): string {
  return value.replace(/[^\w./-]/g, '?').slice(0, 100);
}
