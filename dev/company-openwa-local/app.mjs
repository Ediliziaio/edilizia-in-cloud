/** Start the official app on its existing origin, with only company WhatsApp routed locally. */
import { readFileSync } from "node:fs";
import { createServer } from "vite";
for (
  const line of readFileSync("work/completion-build/.env.public", "utf8").split(
    "\n",
  )
) {
  const m = /^(VITE_SUPABASE_URL|VITE_SUPABASE_PUBLISHABLE_KEY)=(.*)$/.exec(
    line,
  );
  if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
process.env.VITE_COMPANY_OPENWA_LOCAL = "1";
const server = await createServer({
  server: {
    host: "127.0.0.1",
    port: 5192,
    strictPort: true,
    proxy: {
      "/__company-openwa-local": {
        target: "http://127.0.0.1:8799",
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/__company-openwa-local/, ""),
      },
    },
  },
});
await server.listen();
console.log(
  "Official app with local WhatsApp backend: http://127.0.0.1:5192/azienda/whatsapp-locale?tab=numeri",
);
