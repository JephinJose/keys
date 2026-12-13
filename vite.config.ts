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
      const publicFiles = ['icon.svg', 'manifest.webmanifest'];
      const hash = createHash('sha256').update(template);
      for (const file of publicFiles) hash.update(readFileSync(`public/${file}`));
      for (const item of Object.values(bundle)) hash.update(item.type === 'chunk' ? item.code : item.source);
      const files = ['./', ...publicFiles, ...Object.keys(bundle).filter((f) => f !== 'index.html')];
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template
          .replace('__VERSION__', hash.digest('hex').slice(0, 12))
          .replace('__FILES__', JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  base: './', // works from any folder, such as GitHub Pages
  plugins: [offline()],
  build: { target: 'safari17' },
  test: { include: ['tests/**/*.test.ts'] },
});
