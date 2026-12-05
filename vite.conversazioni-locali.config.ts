import { conversazioniLocali } from './dev/conversazioni-locali/plugin';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react-swc';
import path from 'node:path';
export default defineConfig({
 root:path.resolve(__dirname,'dev/conversazioni-locali'),envDir:false,publicDir:path.resolve(__dirname,'public'),plugins:[react(),conversazioniLocali()],
 resolve:{alias:[{find:'@/integrations/supabase/client',replacement:path.resolve(__dirname,'dev/conversazioni-locali/client.ts')},{find:'@/lib/campo/lingua/LinguaCampo',replacement:path.resolve(__dirname,'dev/conversazioni-locali/language.ts')},{find:'@',replacement:path.resolve(__dirname,'src')}]},
 cacheDir:'/private/tmp/eic-conversazioni-vite',server:{host:'127.0.0.1',port:8117,strictPort:true,fs:{allow:[__dirname],deny:['**/.env*','**/.pgdata/**']}},
});
