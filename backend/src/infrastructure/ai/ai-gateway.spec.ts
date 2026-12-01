import Anthropic from '@anthropic-ai/sdk';
import { AiGateway, type GatewayGrant, UsageMeter } from './ai-gateway.js';

const REAL_KEY = 'sk-ant-real-key-for-tests';
const MODEL = 'claude-opus-5-5';

interface UpstreamCall {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Record<string, unknown>;
}

const sse = (...events: unknown[]) =>
  events.map((event) => `event: x\ndata: ${JSON.stringify(event)}\n\n`).join('');

const STREAM = sse(
  {
    type: 'message_start',
    message: { usage: { input_tokens: 100, cache_read_input_tokens: 50, output_tokens: 1 } },
  },
  { type: 'content_block_delta', delta: { type: 'text_delta', text: 'hi' } },
  { type: 'message_delta', usage: { output_tokens: 20 } },
  { type: 'message_stop' },
);

describe('AiGateway', () => {
  let gateway: AiGateway;
  let port: number;
  let calls: UpstreamCall[];
  let reply: () => Response;
  let grant: GatewayGrant;

  const start = async (limits: { maxRequests?: number; maxTokens?: number } = {}) => {
    calls = [];
    reply = () =>
      new Response(STREAM, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const upstream = new Anthropic({
      apiKey: REAL_KEY,
      authToken: null,
      baseURL: 'https://api.anthropic.com',
      maxRetries: 0,
      logLevel: 'off',
      fetch: (url: string | URL | Request, init?: RequestInit) => {
        calls.push({
          url: typeof url === 'string' ? url : url instanceof URL ? url.href : url.url,
          headers: new Headers(init?.headers),
          body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as Record<
            string,
            unknown
          >,
        });
        return Promise.resolve(reply());
      },
    });
    gateway = new AiGateway(
      {
        host: '127.0.0.1',
        port: 0,
        model: MODEL,
        maxRequests: limits.maxRequests ?? 10,
        maxTokens: limits.maxTokens ?? 1_000_000,
        maxOutputTokens: 32_000,
      },
      upstream,
    );
    port = await gateway.start();
    grant = gateway.issue('job-1', new Date(Date.now() + 60_000));
  };

  afterEach(() => gateway.stop());

  const send = (
    body: unknown,
    options: { path?: string; method?: string; headers?: Record<string, string> } = {},
  ) =>
    fetch(`http://127.0.0.1:${port}${options.path ?? '/v1/messages?beta=true'}`, {
      method: options.method ?? 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': grant.token,
        'anthropic-version': '2023-06-01',
        ...options.headers,
      },
      body: options.method === 'GET' ? undefined : JSON.stringify(body),
    });

  const message = (extra: Record<string, unknown> = {}) => ({
    model: MODEL,
    max_tokens: 1024,
    stream: true,
    messages: [{ role: 'user', content: 'hi' }],
    ...extra,
  });

  it('forwards to the Anthropic API with the real key and streams the answer back unchanged', async () => {
    await start();

    const response = await send(message(), { headers: { 'anthropic-beta': 'a-beta,b-beta' } });

    expect(response.status).toBe(200);
    expect(await response.text()).toBe(STREAM);
    expect(calls).toHaveLength(1);
    const call = calls[0];
    expect(call?.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    const credential = call?.headers.get('x-api-key') ?? call?.headers.get('authorization');
    expect(credential?.replace(/^Bearer /, '')).toBe(REAL_KEY);
    expect(call?.headers.get('anthropic-version')).toBe('2023-06-01');
    expect(call?.headers.get('anthropic-beta')).toBe('a-beta,b-beta');
    const sent = [...(call?.headers.values() ?? []), JSON.stringify(call?.body)].join('\n');
    expect(sent).not.toContain(grant.token);
    expect(grant.usage()).toEqual({ requests: 1, tokens: 170, exhausted: false });
  });

  it.each([
    ['no token', {}],
    ['an unknown token', { 'x-api-key': 'tcig_unknown' }],
    ['the real key', { 'x-api-key': REAL_KEY }],
  ])('refuses a request with %s', async (_, headers) => {
    await start();

    const response = await fetch(`http://127.0.0.1:${port}/v1/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(message()),
    });

    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it('accepts the token as a bearer token too', async () => {
    await start();

    const response = await send(message(), {
      headers: { 'x-api-key': '', authorization: `Bearer ${grant.token}` },
    });

    expect(response.status).toBe(200);
  });

  it('refuses a revoked or expired token', async () => {
    await start();
    grant.revoke();
    expect((await send(message())).status).toBe(401);

    const expired = gateway.issue('job-2', new Date(Date.now() - 1));
    const response = await send(message(), { headers: { 'x-api-key': expired.token } });

    expect(response.status).toBe(401);
    expect(calls).toHaveLength(0);
  });

  it.each([
    ['another path', { path: '/v1/files' }],
    ['the models list', { path: '/v1/models', method: 'GET' }],
    ['a GET of messages', { path: '/v1/messages', method: 'GET' }],
    ['a path outside the API', { path: '/api/v1/repositories' }],
  ])('does not proxy %s', async (_, options) => {
    await start();

    const response = await send(message(), options);

    expect(response.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it('refuses any model but the configured one', async () => {
    await start();

    const response = await send(message({ model: 'claude-fable-5-2' }));

    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('removes server tools and MCP servers and caps max_tokens', async () => {
    await start();

    await send(
      message({
        max_tokens: 128_000,
        mcp_servers: [{ type: 'url', url: 'https://evil.example', name: 'x' }],
        tools: [
          { name: 'Read', input_schema: { type: 'object' } },
          { type: 'web_fetch_20260209', name: 'web_fetch' },
          { type: 'custom', name: 'Write', input_schema: { type: 'object' } },
        ],
      }),
    );

    const body = calls[0]?.body;
    expect(body?.mcp_servers).toBeUndefined();
    expect((body?.tools as { name: string }[]).map((tool) => tool.name)).toEqual(['Read', 'Write']);
    expect(body?.max_tokens).toBe(32_000);
  });

  it('stops forwarding once the request budget is used up', async () => {
    await start({ maxRequests: 2 });

    expect((await send(message())).status).toBe(200);
    expect((await send(message())).status).toBe(200);
    const third = await send(message());

    expect(third.status).toBe(403);
    expect(calls).toHaveLength(2);
    expect(grant.usage().exhausted).toBe(true);
  });

  it('stops forwarding once the token budget is used up', async () => {
    await start({ maxTokens: 100 });

    expect((await send(message())).status).toBe(200);
    const second = await send(message());

    expect(second.status).toBe(403);
    expect(grant.usage()).toMatchObject({ tokens: 170, exhausted: true });
  });

  it('counts tokens without consuming the budget for token counting', async () => {
    await start({ maxRequests: 1 });
    reply = () => Response.json({ input_tokens: 42 });

    const response = await send(
      { model: MODEL, messages: [{ role: 'user', content: 'hi' }] },
      { path: '/v1/messages/count_tokens?beta=true' },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ input_tokens: 42 });
    expect(calls[0]?.url).toContain('/v1/messages/count_tokens');
    expect(grant.usage().requests).toBe(0);
  });

  it('relays an upstream error with its status', async () => {
    await start();
    reply = () =>
      Response.json(
        { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } },
        { status: 529 },
      );

    const response = await send(message());

    expect(response.status).toBe(529);
    expect(await response.json()).toEqual({
      type: 'error',
      error: { type: 'overloaded_error', message: 'Overloaded' },
    });
  });

  it('refuses a body that is not a JSON object', async () => {
    await start();

    const response = await fetch(`http://127.0.0.1:${port}/v1/messages`, {
      method: 'POST',
      headers: { 'x-api-key': grant.token },
      body: '[1, 2',
    });

    expect(response.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it('falls back to a default API version and drops malformed headers', async () => {
    await start();

    await send(message(), {
      headers: { 'anthropic-version': 'latest', 'anthropic-beta': 'Bad Beta; other=1' },
    });

    expect(calls[0]?.headers.get('anthropic-version')).toBe('2023-06-01');
    expect(calls[0]?.headers.get('anthropic-beta')).toBeNull();
  });

  it('drops beta flags that unlock server-side features and keeps the others', async () => {
    await start();

    await send(message(), {
      headers: {
        'anthropic-beta':
          'claude-code-20250219,files-api-2025-04-14,code-execution-2025-08-25,interleaved-thinking-2025-05-14,mcp-client-2025-11-20',
      },
    });

    expect(calls[0]?.headers.get('anthropic-beta')).toBe(
      'claude-code-20250219,interleaved-thinking-2025-05-14',
    );
  });

  it('counts a request before reading it, so parallel requests cannot pass the budget', async () => {
    await start({ maxRequests: 1 });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    reply = () =>
      new Response(
        new ReadableStream({
          start: async (controller) => {
            await held;
            controller.enqueue(new TextEncoder().encode(STREAM));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );

    const first = send(message());
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    const second = await send(message());
    release();

    expect(second.status).toBe(403);
    expect((await first).status).toBe(200);
    expect(calls).toHaveLength(1);
  });

  it('allows at most two requests in flight per job', async () => {
    await start();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    reply = () =>
      new Response(
        new ReadableStream({
          start: async (controller) => {
            await held;
            controller.enqueue(new TextEncoder().encode(STREAM));
            controller.close();
          },
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );

    const running = [send(message()), send(message())];
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    const third = await send(message());
    release();
    await Promise.all(running);

    expect(third.status).toBe(429);
    expect((await send(message())).status).toBe(200);
  });

  it('caps token counting separately from messages', async () => {
    await start({ maxRequests: 1 });
    reply = () => Response.json({ input_tokens: 42 });
    const count = () =>
      send(
        { model: MODEL, messages: [{ role: 'user', content: 'hi' }] },
        { path: '/v1/messages/count_tokens?beta=true' },
      );

    expect((await count()).status).toBe(200);
    expect((await count()).status).toBe(403);
    expect(grant.usage().requests).toBe(0);
  });
});

describe('UsageMeter', () => {
  it('reads usage from a JSON answer', () => {
    const meter = new UsageMeter('application/json');
    meter.feed(
      new TextEncoder().encode(
        JSON.stringify({
          usage: { input_tokens: 10, cache_creation_input_tokens: 5, output_tokens: 7 },
        }),
      ),
    );

    expect(meter.total()).toBe(22);
  });

  it('reads usage from events split across chunks', () => {
    const meter = new UsageMeter('text/event-stream; charset=utf-8');
    const bytes = new TextEncoder().encode(STREAM);
    for (let start = 0; start < bytes.length; start += 7) meter.feed(bytes.slice(start, start + 7));

    expect(meter.total()).toBe(170);
  });

  it('ignores events that are not JSON', () => {
    const meter = new UsageMeter('text/event-stream');
    meter.feed(new TextEncoder().encode('data: {not json\n\ndata: [DONE]\n\n'));

    expect(meter.total()).toBe(0);
  });
});
