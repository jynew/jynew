import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fetchWithRetry,
  isRetryableHttpStatus,
  withRetryQueryParam,
} from '../../platform/resilientFetch';
import { importWithRetry } from '../../platform/lazyWithRetry';
import { transformHtmlForResilientBoot } from '../../../scripts/resilientBootHtml';

describe('Row 257: Web resilient loading, retry, cache-busting, and boot splash', () => {
  it('withRetryQueryParam appends cache-busting query on HTTP/relative URLs and leaves non-HTTP schemes untouched', () => {
    expect(withRetryQueryParam('/jynew/assets/index-abc.js', 0)).toBe('/jynew/assets/index-abc.js');
    expect(withRetryQueryParam('/jynew/assets/index-abc.js', 2)).toBe(
      '/jynew/assets/index-abc.js?_jyx3_r=2'
    );
    expect(withRetryQueryParam('https://jynew.github.io/jynew/mods/catalog.json?jyx3-net=1', 1)).toBe(
      'https://jynew.github.io/jynew/mods/catalog.json?jyx3-net=1&_jyx3_r=1'
    );
    expect(withRetryQueryParam('blob:https://jynew.github.io/1234', 2)).toBe(
      'blob:https://jynew.github.io/1234'
    );
    expect(withRetryQueryParam('data:image/png;base64,AAAA', 2)).toBe('data:image/png;base64,AAAA');
    expect(withRetryQueryParam('jyx3mod://local/a.glb', 2)).toBe('jyx3mod://local/a.glb');
  });

  it('fetchWithRetry retries transient network drops and 503 responses with cache-busting, but does not retry 404', async () => {
    const seenUrls: string[] = [];
    const retries: number[] = [];
    let call = 0;

    const fakeFetch: typeof fetch = async (input) => {
      seenUrls.push(String(input));
      call++;
      if (call === 1) throw new TypeError('Failed to fetch');
      if (call === 2) return new Response('Service Unavailable', { status: 503 });
      return new Response('ok', { status: 200 });
    };

    const res = await fetchWithRetry('https://jynew.github.io/jynew/mods/sample.json', undefined, {
      retries: 3,
      baseDelayMs: 5,
      fetchImpl: fakeFetch,
      onRetry: (info) => retries.push(info.attempt),
    });

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('ok');
    expect(retries).toEqual([1, 2]);
    expect(seenUrls).toEqual([
      'https://jynew.github.io/jynew/mods/sample.json',
      'https://jynew.github.io/jynew/mods/sample.json?_jyx3_r=1',
      'https://jynew.github.io/jynew/mods/sample.json?_jyx3_r=2',
    ]);

    let notFoundCalls = 0;
    const res404 = await fetchWithRetry('https://jynew.github.io/jynew/missing.json', undefined, {
      retries: 3,
      baseDelayMs: 5,
      fetchImpl: async () => {
        notFoundCalls++;
        return new Response('Not Found', { status: 404 });
      },
    });
    expect(res404.status).toBe(404);
    expect(notFoundCalls).toBe(1);
    expect(isRetryableHttpStatus(503)).toBe(true);
    expect(isRetryableHttpStatus(404)).toBe(false);
  });

  it('fetchWithRetry aborts hung transfers on timeoutMs and recovers on the next attempt', async () => {
    let attempts = 0;
    const fakeFetch: typeof fetch = (_input, init) =>
      new Promise((resolve, reject) => {
        attempts++;
        if (attempts === 1) {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Timed out', 'AbortError'));
          });
          return;
        }
        resolve(new Response('recovered', { status: 200 }));
      });

    const res = await fetchWithRetry('https://jynew.github.io/jynew/assets/scene.glb', undefined, {
      retries: 2,
      timeoutMs: 30,
      baseDelayMs: 5,
      fetchImpl: fakeFetch,
    });
    expect(res.status).toBe(200);
    expect(await res.text()).toBe('recovered');
    expect(attempts).toBe(2);
  });

  it('importWithRetry retries transient dynamic import failures before resolving', async () => {
    let tries = 0;
    const mod = await importWithRetry(
      async () => {
        tries++;
        if (tries < 3) throw new Error('Failed to fetch dynamically imported module');
        return { ready: true };
      },
      { retries: 3, baseDelayMs: 5 }
    );
    expect(mod).toEqual({ ready: true });
    expect(tries).toBe(3);
  });

  it('transformHtmlForResilientBoot extracts entry scripts and styles into #jyx3-boot-manifest while preserving modulepreload and static tags', () => {
    const builtHtml = `<!doctype html>
<html>
  <head>
    <style data-jyx3-static="1">body{margin:0}</style>
    <script type="module" crossorigin src="/jynew/assets/index-abc123.js"></script>
    <link rel="modulepreload" crossorigin href="/jynew/assets/vendor-react-111.js">
    <link rel="stylesheet" crossorigin href="/jynew/assets/index-def456.css">
  </head>
  <body>
    <script data-jyx3-static="1">window.__JYX3_BOOT__={start(){}};</script>
    <div id="root"></div>
  </body>
</html>`;

    const { html, manifest } = transformHtmlForResilientBoot(builtHtml);
    expect(manifest).toEqual({
      styles: ['/jynew/assets/index-def456.css'],
      scripts: ['/jynew/assets/index-abc123.js'],
    });
    expect(html).not.toContain('<script type="module" crossorigin src="/jynew/assets/index-abc123.js">');
    expect(html).not.toContain('<link rel="stylesheet" crossorigin href="/jynew/assets/index-def456.css">');
    expect(html).toContain('<link rel="modulepreload" crossorigin href="/jynew/assets/vendor-react-111.js">');
    expect(html).toContain('data-jyx3-static="1"');
    expect(html).toContain('id="jyx3-boot-manifest"');
    expect(html).toContain('window.__JYX3_BOOT__.start()');
  });

  it('index.html ships ink-landscape Frame-0 boot splash, progress bar, 5-locale copy, and retry/reload controls; jyx3-sw.js bypasses cache-bust params', () => {
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    expect(indexHtml).toContain('id="jyx3-boot-splash"');
    expect(indexHtml).toContain('/src/assets/ink/ferry.webp');
    expect(indexHtml).toContain('id="jyx3-boot-bar"');
    expect(indexHtml).toContain('id="jyx3-boot-pct"');
    expect(indexHtml).toContain('id="jyx3-boot-retry"');
    expect(indexHtml).toContain('id="jyx3-boot-reload"');
    expect(indexHtml).toContain('__jyx3_reload');
    for (const loc of ["'zh-CN'", "'zh-TW'", 'en:', 'ja:', 'ko:']) {
      expect(indexHtml).toContain(loc);
    }

    const sw = fs.readFileSync(path.resolve(process.cwd(), 'public/jyx3-sw.js'), 'utf8');
    expect(sw).toContain('__jyx3_reload');
    expect(sw).toContain('_jyx3_r');
    expect(sw).toContain('fetchWithTimeout');
    expect(sw).toContain('resilientNetworkFetch');
  });
});
