import {defineConfig} from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
const project = path.resolve(__dirname, "../..");
export default defineConfig({root:__dirname,publicDir:path.join(project,"public"),build:{copyPublicDir:false},plugins:[react()],resolve:{alias:[
  {find:"@/components/whatsapp/WhatsAppComposer",replacement:path.join(__dirname,"meta-placeholder.tsx")},
  {find:"@/contexts/AuthContext",replacement:path.join(__dirname,"fixtures.ts")},
  {find:"@/integrations/supabase/client",replacement:path.join(__dirname,"fixtures.ts")},
  {find:"@/lib/campo/lingua/LinguaCampo",replacement:path.join(__dirname,"fixtures.ts")},
  {find:"@/hooks/useCompanyWhatsappLocale",replacement:path.join(__dirname,"fixtures.ts")},
  {find:"@/hooks/usePermissions",replacement:path.join(__dirname,"fixtures.ts")},
  {find:"@",replacement:path.join(project,"src")},
]},server:{host:"127.0.0.1",port:8086,strictPort:true,fs:{allow:[project]}},cacheDir:path.join(project,"node_modules/.vite/whatsapp-ux")});
