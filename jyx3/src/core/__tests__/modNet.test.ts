import { describe, expect, it, vi } from 'vitest';
import { buildModNetUrl, isModNetUrlAllowed, performModNetRequest } from '../runtime/modNet';
import { ModNetworkSchema, ModPackageSchema } from '../schema/modSchema';

describe('sdk.net.request allowlist', () => {
  const allow = ['https://example.com/api/', 'http://LOCALHOST:8080'];

  it('matches declared prefixes only', () => {
    expect(isModNetUrlAllowed('https://example.com/api/', allow)).toBe(true);
    expect(isModNetUrlAllowed('https://example.com/api/list.php?x=1', allow)).toBe(true);
    expect(isModNetUrlAllowed('https://EXAMPLE.com/api/a', allow)).toBe(true);
    expect(isModNetUrlAllowed('https://example.com/apix', allow)).toBe(false);
    expect(isModNetUrlAllowed('https://example.com/', allow)).toBe(false);
    expect(isModNetUrlAllowed('http://example.com/api/', allow)).toBe(false);
    expect(isModNetUrlAllowed('https://example.com.evil.net/api/', allow)).toBe(false);
    expect(isModNetUrlAllowed('https://user:pw@example.com/api/', allow)).toBe(false);
    expect(isModNetUrlAllowed('http://localhost:8080/x', allow)).toBe(true);
    expect(isModNetUrlAllowed('http://localhost:8080', allow)).toBe(true);
    expect(isModNetUrlAllowed('http://localhost:8081/x', allow)).toBe(false);
    expect(isModNetUrlAllowed('file:///c:/x', ['file:///'])).toBe(false);
    expect(isModNetUrlAllowed('https://example.com/api/', undefined)).toBe(false);
  });

  it('appends query params', () => {
    expect(buildModNetUrl('https://a.com/x?mode=1', { page: 2, q: '小 虾', skip: undefined })).toBe(
      'https://a.com/x?mode=1&page=2&q=%E5%B0%8F+%E8%99%BE'
    );
  });

  it('refuses undeclared URLs without fetching', async () => {
    const fetchImpl = vi.fn();
    const res = await performModNetRequest({ url: 'https://other.com/' }, allow, fetchImpl as unknown as typeof fetch);
    expect(res).toMatchObject({ ok: false, status: 0, error: 'not-allowed' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('sends GET / POST and returns text', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":1}', { status: 200 }));
    const res = await performModNetRequest(
      { url: 'https://example.com/api/up', method: 'POST', body: { a: 1 }, headers: { Cookie: 'x', Accept: 'text/plain' } },
      allow,
      fetchImpl as unknown as typeof fetch
    );
    expect(res).toMatchObject({ ok: true, status: 200, text: '{"ok":1}' });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(init.credentials).toBe('omit');
    expect(init.headers).toEqual({ accept: 'text/plain', 'content-type': 'application/json' });
  });

  it('reports network failures instead of throwing', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const res = await performModNetRequest({ url: 'https://example.com/api/' }, allow, fetchImpl as unknown as typeof fetch);
    expect(res).toMatchObject({ ok: false, status: 0, error: 'network' });
  });

  it('validates the manifest network block', () => {
    expect(ModNetworkSchema.safeParse({ allow: ['https://example.com/api/'] }).success).toBe(true);
    expect(ModNetworkSchema.safeParse({ allow: ['ftp://example.com/'] }).success).toBe(false);
    expect(ModPackageSchema.shape.network).toBeDefined();
  });
});
