import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const at = (p) => resolve(root, p);

// The D&D Director (director/) is kept exactly as it is in the Osmotic-Expanse repo. This plugin lets its
// files run in a browser: its absolute imports find their files, and its few Node-only lines get stand-ins.
function directorCompat() {
  return {
    name: 'director-compat',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.startsWith('/engine/')) return at(`director${source}`);
      if (source === '/pdfread.js') return at('campaign/stub-pdfread.js');
      if (source === './scene.js' && importer && importer.replace(/\\/g, '/').endsWith('director/public/app.js')) return at('campaign/scene-wrap.js');
      return null;
    },
    transform(code, id) {
      const f = id.replace(/\\/g, '/');
      if (f.endsWith('director/brain/director.js')) {
        return code
          .replace("import { readFileSync } from 'node:fs';", "import INSTRUCTIONS_TEXT from './instructions.md?raw';")
          .replace("readFileSync(new URL('./instructions.md', import.meta.url), 'utf8')", 'INSTRUCTIONS_TEXT');
      }
      if (f.endsWith('director/public/face3d.js')) return code.replace('await import(`${base}/three-face.js`)', 'await import(/* @vite-ignore */ `${base}/three-face.js`)');
      return null;
    },
  };
}

export default defineConfig({
  plugins: [directorCompat()],
  worker: { format: 'es' }, // Kokoro (Transformers.js) needs an ES module worker
  define: { 'process.env': '{}' },
  resolve: {
    alias: {
      'node:fs': at('campaign/shims/fs.js'),
      'node:path': at('campaign/shims/path.js'),
      'node:crypto': at('campaign/shims/crypto.js'),
    },
  },
  build: {
    chunkSizeWarningLimit: 6000,
    rollupOptions: { input: { main: at('index.html'), director: at('director.html'), player: at('player.html'), table: at('table.html') } },
  },
});
