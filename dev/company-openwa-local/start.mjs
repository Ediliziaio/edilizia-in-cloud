import { build } from "esbuild";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
await mkdir("work/company-openwa-local-runtime", {
  recursive: true,
  mode: 0o700,
});
await build({
  entryPoints: ["dev/company-openwa-local/server.ts"],
  outfile: "work/company-openwa-local-runtime/server.mjs",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  plugins: [{
    name: "supabase-edge-import",
    setup(b) {
      b.onResolve(
        { filter: /^https:\/\/esm.sh\/@supabase\/supabase-js@2$/ },
        () => ({ path: "@supabase/supabase-js", external: true }),
      );
    },
  }],
  banner: { js: "globalThis.Deno ??= {env:{get:(key)=>process.env[key]}};" },
});
await import(resolve("work/company-openwa-local-runtime/server.mjs"));
