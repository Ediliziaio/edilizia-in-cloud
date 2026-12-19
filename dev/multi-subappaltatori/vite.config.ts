import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { resolve } from 'node:path';
import { locale } from './plugin.mjs';
export default defineConfig({
  envDir: resolve('dev/multi-subappaltatori'),
  plugins:[react(),locale()],
  resolve:{alias:[
    {find:'@/integrations/supabase/client',replacement:resolve('dev/multi-subappaltatori/supabase-locale.ts')},
    {find:'@',replacement:resolve('src')},
  ]},
  server:{host:'127.0.0.1',port:5188,strictPort:true},
});
