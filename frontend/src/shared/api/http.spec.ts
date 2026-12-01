import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, request } from './http';

const json = (status: number, body: unknown, statusText = '') =>
  new Response(JSON.stringify(body), {
    status,
    statusText,
    headers: { 'Content-Type': 'application/json' },
  });

function stubFetch(response: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('request', () => {
  it('returns undefined for 204 No Content', async () => {
    stubFetch(new Response(null, { status: 204 }));

    await expect(request('/api/v1/repositories/repo-1', { method: 'DELETE' })).resolves.toBe(
      undefined,
    );
  });

  it('throws an ApiError with the status and the server message', async () => {
    stubFetch(
      json(409, { statusCode: 409, code: 'JOB_ALREADY_ACTIVE', message: 'Already queued' }),
    );

    const error = await request('/api/v1/x').catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 409, message: 'Already queued' });
  });

  it('joins a list of validation messages', async () => {
    stubFetch(json(400, { message: ['path is required', 'path is too long'] }));

    await expect(request('/api/v1/x')).rejects.toThrow('path is required; path is too long');
  });

  it('falls back to the status when the error body is not JSON', async () => {
    stubFetch(new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }));

    await expect(request('/api/v1/x')).rejects.toThrow('Request failed (502 Bad Gateway)');
  });
});
