import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react-swc";
import path from "path";

export default defineConfig({
  plugins: [react(), {
    // I test delle regole pure non caricano il motore Deno nel runtime Node.
    // Il lettore reale è verificato da test:pdf-runtime con lock e versione server.
    name: "edge-npm-runtime-external",
    enforce: "pre",
    resolveId(id) {
      if (id === "npm:jpeg-js@0.4.4") return { id, external: true }; // Il codec reale è verificato in Deno.
      if (id === "npm:pdfjs-dist@4.0.379/legacy/build/pdf.mjs" || id === "npm:pdfjs-dist@4.0.379/legacy/build/pdf.worker.mjs") {
        return { id, external: true };
      }
    },
  }],
  test: {
    environment: "jsdom",
    globals: true,
    // Select e Dialog devono condividere lo stack del focus anche in jsdom.
    server: { deps: { inline: [/@radix-ui\/react-select\//] } },
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
  },
  resolve: {
    dedupe: ["@radix-ui/react-focus-scope", "@radix-ui/react-dismissable-layer"],
    alias: { "https://esm.sh/@supabase/supabase-js@2": "@supabase/supabase-js", "npm:@supabase/supabase-js@2.106.2": "@supabase/supabase-js", "https://esm.sh/pdf-lib@1.17.1": "pdf-lib",
      "https://esm.sh/fontkit@2.0.4": "fontkit", "npm:jspdf@4.2.1": "jspdf", "npm:stripe@14": path.resolve(__dirname, "./src/test/helpers/stripeFinto.ts"), "@": path.resolve(__dirname, "./src") },
  },
});
