import { defineConfig } from 'vite';
import { createMiddleware } from './server/http.ts';

export default defineConfig({
  build: {
    rollupOptions: {
      output: { manualChunks: { supabase: ['@supabase/supabase-js'] } },
    },
  },
  plugins: [{
    name: 'local-battle',
    configureServer(server) {
      server.middlewares.use(createMiddleware());
    },
    configurePreviewServer(server) {
      server.middlewares.use(createMiddleware());
    },
  }],
});
