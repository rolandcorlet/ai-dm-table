import { defineConfig } from 'vite';

export default defineConfig({
  worker: { format: 'es' }, // Kokoro (Transformers.js) needs an ES module worker
  build: { chunkSizeWarningLimit: 6000 },
});
