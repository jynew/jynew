import { describe, expect, it } from 'vitest';
import { normalizeBasePath, withBasePath } from '../../platform/basePath';

describe('basePath helpers', () => {
  it('normalizes root and subpath inputs cleanly', () => {
    expect(normalizeBasePath(undefined)).toBe('/');
    expect(normalizeBasePath('')).toBe('/');
    expect(normalizeBasePath('/')).toBe('/');
    expect(normalizeBasePath('./')).toBe('/');
    expect(normalizeBasePath('jynew')).toBe('/jynew/');
    expect(normalizeBasePath('/jynew')).toBe('/jynew/');
    expect(normalizeBasePath('/jynew/')).toBe('/jynew/');
    expect(normalizeBasePath('sub/path')).toBe('/sub/path/');
  });

  it('keeps root-relative URLs unchanged when base is /', () => {
    expect(withBasePath('/assets/jyx2/ui/sample-bg.png', '/')).toBe('/assets/jyx2/ui/sample-bg.png');
    expect(withBasePath('/mods/catalog.json', '/')).toBe('/mods/catalog.json');
  });

  it('prefixes root-relative URLs under subpath and avoids double-prefixing', () => {
    expect(withBasePath('/assets/jyx2/ui/sample-bg.png', '/jynew/')).toBe(
      '/jynew/assets/jyx2/ui/sample-bg.png'
    );
    expect(withBasePath('/mods/catalog.json', 'jynew')).toBe('/jynew/mods/catalog.json');
    expect(withBasePath('/jynew/assets/jyx2/ui/sample-bg.png', '/jynew/')).toBe(
      '/jynew/assets/jyx2/ui/sample-bg.png'
    );
  });

  it('preserves external, data, blob, protocol-relative, and relative URLs', () => {
    expect(withBasePath('https://cdn.example.com/a.png', '/jynew/')).toBe(
      'https://cdn.example.com/a.png'
    );
    expect(withBasePath('http://localhost:1420/a.png', '/jynew/')).toBe(
      'http://localhost:1420/a.png'
    );
    expect(withBasePath('blob:https://example.com/123', '/jynew/')).toBe(
      'blob:https://example.com/123'
    );
    expect(withBasePath('data:image/png;base64,AAA', '/jynew/')).toBe(
      'data:image/png;base64,AAA'
    );
    expect(withBasePath('//cdn.example.com/a.png', '/jynew/')).toBe(
      '//cdn.example.com/a.png'
    );
    expect(withBasePath('assets/models/hero.glb', '/jynew/')).toBe('assets/models/hero.glb');
  });
});
