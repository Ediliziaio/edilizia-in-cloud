// Carica il registro effettivo senza avviare un listener o usare credenziali.
const serve = Deno.serve;
async function carica() {
  try {
    Object.assign(Deno, { serve: () => {} });
    return await import("../supabase/functions/platform-mcp/index.ts");
  } finally {
    Deno.serve = serve;
  }
}
export const { TOOLS, visibile, toolToMcp } = await carica();
if (import.meta.main) console.log(TOOLS.length);
