import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import { resolve } from "node:path";
const root = resolve(__dirname, "dev/prova-preventivi");
const offline = resolve(root, "offline.ts");
export default defineConfig({
  root,
  envDir: false,
  publicDir: false,
  plugins: [react()],
  cacheDir: resolve(__dirname, "node_modules/.vite-prova-preventivi"),
  define: { "import.meta.env.VITE_UFFICIO_LOCAL_COPY": JSON.stringify("1") },
  resolve: {
    alias: [
      { find: "@/lib/campo/lingua/LinguaCampo", replacement: offline },
      { find: "@/integrations/supabase/client", replacement: offline },
      { find: "@capacitor/file-viewer", replacement: offline },
      { find: "@", replacement: resolve(__dirname, "src") },
    ],
  },
  server: {
    host: "127.0.0.1",
    port: 8136,
    strictPort: true,
    fs: { allow: [__dirname] },
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; connect-src 'self' ws://127.0.0.1:8136 blob:; script-src 'self' 'unsafe-inline'; font-src 'self' data:; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-src 'self' blob:; worker-src 'self' blob:; form-action 'none'; object-src 'none'",
    },
  },
});
