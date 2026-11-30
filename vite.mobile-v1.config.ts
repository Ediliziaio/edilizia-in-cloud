import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "node:path";
export default defineConfig({
  root: path.resolve(__dirname, "dev/mobile-v1"),
  publicDir: path.resolve(__dirname, "dev/mobile-v1/public"),
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  cacheDir: path.resolve(__dirname, "node_modules/.vite-mobile-v1"),
  server: {
    host: "127.0.0.1",
    port: 4186,
    strictPort: true,
    fs: { allow: [__dirname] },
  },
  build: {
    outDir: path.resolve(__dirname, "dist-mobile-v1"),
    emptyOutDir: true,
  },
});
