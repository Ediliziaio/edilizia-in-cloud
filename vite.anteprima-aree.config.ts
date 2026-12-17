import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/** Anteprima locale delle aree studio e agenzia, con dati inventati e nessuna connessione al database. */
const qui = (p: string) => path.resolve(__dirname, p);
export default defineConfig({
  root: qui("dev/aree-studio-agenzia"),
  envDir: qui("dev/aree-studio-agenzia"),
  publicDir: qui("public"),
  plugins: [react()],
  // Una cache per porta: due anteprime aperte insieme non se la rubano.
  cacheDir: qui(`node_modules/.vite-anteprima-aree-${process.env.PORTA_ANTEPRIMA ?? 8097}`),
  resolve: {
    dedupe: ["react", "react-dom", "react-router-dom", "@tanstack/react-query"],
    alias: [
      { find: /^@\/integrations\/supabase\/client$/, replacement: qui("dev/aree-studio-agenzia/supabaseFinto.ts") },
      { find: /^@\/contexts\/AuthContext$/, replacement: qui("dev/aree-studio-agenzia/AuthFinto.tsx") },
      { find: "@", replacement: qui("src") },
    ],
  },
  css: { postcss: __dirname },
  server: { host: "127.0.0.1", port: Number(process.env.PORTA_ANTEPRIMA ?? 8097), strictPort: true, fs: { allow: [__dirname, fs.realpathSync(qui("node_modules")), path.resolve(createRequire(import.meta.url).resolve("react/package.json"), "../..")] } },
});
