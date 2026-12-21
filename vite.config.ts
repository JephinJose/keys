import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

/** Emits sw.js with the exact list of built files, so the whole app is cached on first load. */
function offline(): Plugin {
  return {
    name: 'keys-offline',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const template = readFileSync('src/sw.js', 'utf8');
      const publicFiles = ['icon.svg', 'favicon.svg', 'favicon-32.png', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'manifest.webmanifest'];
      const hash = createHash('sha256').update(template);
      for (const file of publicFiles) hash.update(readFileSync(`public/${file}`));
      for (const item of Object.values(bundle)) hash.update(item.type === 'chunk' ? item.code : item.source);
      const files = ['./', ...publicFiles, ...Object.keys(bundle).filter((f) => f !== 'index.html')];
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__CACHE__', hash.digest('hex').slice(0, 12))
          .replace('__FILES__', JSON.stringify(files)),
      });
    },
  };
}

function version(): string {
  try {
    return execSync('git describe --always --dirty', { encoding: 'utf8' }).trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version()) },
  base: './', // works from any folder, such as GitHub Pages
  plugins: [offline()],
  build: { target: 'safari17' },
  test: { include: ['tests/**/*.test.ts'] },
});
