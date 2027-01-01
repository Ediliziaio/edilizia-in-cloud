import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import { resolve } from 'node:path';
import { locale } from './plugin.mjs';
import tailwindcss from 'tailwindcss';
import tema from '../../tailwind.config';
// Stesso tema dell'app, cercando le classi solo nei componenti che il laboratorio mostra.
const css={...tema,content:['./dev/multi-subappaltatori/*.tsx','./src/components/ui/**/*.tsx','./src/components/orders/**/*.tsx','./src/components/subappaltatori/**/*.tsx','./src/components/shared/**/*.tsx','./src/components/sicurezza/**/*.tsx','./src/components/suppliers/**/*.tsx','./src/pages/azienda/SubappaltatoreDetail.tsx']};
export default defineConfig({
  envDir: resolve('dev/multi-subappaltatori'),
  plugins:[react(),locale()],
  resolve:{alias:[
    {find:'@/integrations/supabase/client',replacement:resolve('dev/multi-subappaltatori/supabase-locale.ts')},
    {find:'@/hooks/usePermissions',replacement:resolve('dev/multi-subappaltatori/permessi-locali.ts')},
    {find:'@',replacement:resolve('src')},
  ]},
  css:{postcss:{plugins:[tailwindcss(css)]}},
  // Senza questo elenco Vite esamina ogni HTML del progetto prima di rispondere.
  optimizeDeps:{entries:['dev/multi-subappaltatori/index.html','dev/multi-subappaltatori/collaudo.html','dev/multi-subappaltatori/collaudo-sal.html']},
  cacheDir:resolve('node_modules/.vite-multi-subappaltatori'),
  server:{host:'127.0.0.1',port:5188,strictPort:true},
});
