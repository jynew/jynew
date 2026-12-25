/**
 * Post-processes Vite's built `index.html` so production entry stylesheets and module scripts
 * are handed to the inline Frame-0 resilient boot loader (`#jyx3-boot-manifest`) instead of
 * failing silently on a blank screen when GitHub Pages / CDN transfers drop or get stuck on 304.
 *
 * Dev mode (`vite serve`) never runs this transform so native HMR stays 100% untouched.
 */

export interface ResilientBootManifest {
  styles: string[];
  scripts: string[];
}

const ENTRY_SCRIPT_RE =
  /<script\b[^>]*\btype=(["'])module\1[^>]*\bsrc=(["'])([^"']+)\2[^>]*><\/script>\s*/gi;

const ENTRY_STYLE_RE =
  /<link\b[^>]*\brel=(["'])stylesheet\1[^>]*\bhref=(["'])([^"']+)\2[^>]*\/?>\s*/gi;

const ENTRY_STYLE_HREF_FIRST_RE =
  /<link\b[^>]*\bhref=(["'])([^"']+)\1[^>]*\brel=(["'])stylesheet\3[^>]*\/?>\s*/gi;

export function transformHtmlForResilientBoot(html: string): {
  html: string;
  manifest: ResilientBootManifest;
} {
  const styles: string[] = [];
  const scripts: string[] = [];

  let next = html.replace(ENTRY_STYLE_RE, (full, _q1, _q2, href: string) => {
    if (full.includes('data-jyx3-static')) return full;
    if (!styles.includes(href)) styles.push(href);
    return '';
  });

  next = next.replace(ENTRY_STYLE_HREF_FIRST_RE, (full, _q1, href: string) => {
    if (full.includes('data-jyx3-static')) return full;
    if (!styles.includes(href)) styles.push(href);
    return '';
  });

  next = next.replace(ENTRY_SCRIPT_RE, (full, _q1, _q2, src: string) => {
    if (full.includes('data-jyx3-static')) return full;
    if (!scripts.includes(src)) scripts.push(src);
    return '';
  });

  if (styles.length === 0 && scripts.length === 0) {
    return { html, manifest: { styles, scripts } };
  }

  const manifestJson = JSON.stringify({ styles, scripts }).replace(/</g, '\\u003c');
  const manifestTag = `<script id="jyx3-boot-manifest" type="application/json">${manifestJson}</script>\n    <script>window.__JYX3_BOOT__&&window.__JYX3_BOOT__.start();</script>\n  `;

  if (next.includes('</body>')) {
    next = next.replace('</body>', `${manifestTag}</body>`);
  } else {
    next += `\n${manifestTag}`;
  }

  return { html: next, manifest: { styles, scripts } };
}
