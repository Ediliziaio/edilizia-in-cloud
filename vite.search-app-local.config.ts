import { defineConfig, mergeConfig } from 'vite';
import path from 'node:path';
import appConfig from './vite.config';

// Full application, original invoice pages. Only the search hook uses the
// isolated Demo2 database already running on loopback:8109. No remote DDL.
export default defineConfig(async environment => mergeConfig(
  typeof appConfig === 'function' ? await appConfig(environment) : appConfig,
  {
    define: { 'import.meta.env.VITE_SEARCH_ENGINE_V3': JSON.stringify('1') },
    plugins: [{
      name: 'invoice-search-local-app-adapter', enforce: 'pre',
      resolveId(source, importer) {
        if (importer?.replaceAll('\\', '/').endsWith('/src/hooks/useInvoiceSearch.ts') &&
          (source === '@/integrations/supabase/client' || source.replaceAll('\\', '/').endsWith('/src/integrations/supabase/client'))) {
          return path.resolve(__dirname, 'dev/search-engine/client.ts');
        }
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          try {
            const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname).replaceAll('\\', '/');
            if (/(?:^|\/)demo2[^/]*\.json$/i.test(pathname) || /(?:^|\/)\.env[^/]*(?:\/|$)/i.test(pathname)) {
              res.writeHead(403); res.end(); return;
            }
          } catch { res.writeHead(400); res.end(); return; }
          next();
        });
        server.middlewares.use('/__search-engine/rpc', (req, res, next) => {
          if (req.method !== 'POST' || !['localhost:8080', '127.0.0.1:8080'].includes(req.headers.host ?? '') ||
            req.headers.origin !== `http://${req.headers.host}`) {
            res.writeHead(403, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ message: 'Ricerca locale disponibile solo da questa app locale.' })); return;
          }
          next();
        });
      },
    }],
    server: {
      host: '127.0.0.1', port: 8080, strictPort: true,
      fs: { deny: ['**/demo2*.json', '**/.env*', '**/.pgdata/**'] },
      proxy: {
        '/__search-engine/rpc': {
          target: 'http://127.0.0.1:8109', changeOrigin: true,
          headers: { origin: 'http://127.0.0.1:8109' },
        },
      },
    },
  },
));
