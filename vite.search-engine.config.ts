import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'node:path';
import { searchEngineLab } from './dev/search-engine/plugin';

// Dedicated isolated preview. It never imports the application's real Supabase client.
export default defineConfig({
  root: path.resolve(__dirname, 'dev/search-engine'), publicDir: path.resolve(__dirname, 'public'),
  plugins: [react(), searchEngineLab()],
  define: { 'import.meta.env.VITE_SEARCH_ENGINE_V3': JSON.stringify('1') },
  resolve: { alias: [
    { find: '@/integrations/supabase/client', replacement: path.resolve(__dirname, 'dev/search-engine/client.ts') },
    { find: '@/contexts/AuthContext', replacement: path.resolve(__dirname, 'dev/search-engine/auth.ts') },
    { find: '@/hooks/useEffectiveCompanyId', replacement: path.resolve(__dirname, 'dev/search-engine/auth.ts') },
    { find: '@/lib/campo/lingua/LinguaCampo', replacement: path.resolve(__dirname, 'dev/search-engine/language.ts') },
    { find: '@', replacement: path.resolve(__dirname, 'src') },
  ] },
  cacheDir: '/private/tmp/eic-search-engine-vite-cache',
  build: { outDir: '/private/tmp/eic-search-engine-build', emptyOutDir: true, copyPublicDir: false },
  server: { host: '127.0.0.1', port: 8109, strictPort: true,
    fs: { allow: [__dirname], deny: ['**/demo2*.json', '**/.env*', '**/.pgdata/**'] } },
});
