/**
 * «Proponi»: lato server MCP (supabase/functions/platform-mcp/), non lato database
 * (vedi agenteLivelloProponiAccessi.test.ts per la migrazione). Tiene ferme, sul testo
 * attuale di index.ts/lib.ts, le proprietà che contano — non solo che il codice "ci sia",
 * ma che una modifica futura non le rimetta in silenzio:
 *
 *  - scopesPerLivello tratta 'proponi' come 'operativo' (altrimenti lo strumento di
 *    scrittura non sarebbe nemmeno "visibile" per un connettore proponi);
 *  - l'intercettazione (accoda invece di eseguire) avviene DOPO la prenotazione/dedup/
 *    rate-limit (mcp_reserve_tool_call) e PRIMA di tool.handler — mai dopo;
 *  - il metodo interno "interno/agente_esegui" è protetto da un segreto a confronto
 *    costante, controllato PRIMA di qualunque autenticazione normale del connettore;
 *  - l'esecuzione approvata ricostruisce un KeyCtx fresco da mcp_oauth_grants (non
 *    riusa valori salvati nella coda) e richiama visibile()/negatoAllAttore() prima di
 *    tool.handler — stessi controlli della chiamata diretta, nessuna scorciatoia;
 *  - il nome dell'header del segreto combacia con quello che la migrazione SQL manda
 *    (private.agente_azione_sveglia): altrimenti il trigger sveglierebbe un endpoint
 *    che risponde sempre 401, e "proponi" approvato non eseguirebbe mai.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RADICE = join(__dirname, "../../..");
const INDEX_TS = readFileSync(join(RADICE, "supabase/functions/platform-mcp/index.ts"), "utf8");
const LIB_TS = readFileSync(join(RADICE, "supabase/functions/platform-mcp/lib.ts"), "utf8");
const MIGRAZIONE = readFileSync(join(RADICE, "supabase/migrations/20290901661000_mcp_livello_proponi.sql"), "utf8");

describe("livello proponi: index.ts/lib.ts", () => {
  it("scopesPerLivello tratta 'proponi' come 'operativo'", () => {
    expect(LIB_TS).toMatch(/livello !== "operativo" && livello !== "proponi"/);
  });

  it("KeyCtx porta il livello (solo OAuth)", () => {
    expect(LIB_TS).toMatch(/livello\?:\s*string/);
    expect(INDEX_TS).toMatch(/livello:\s*selected\.livello as string/);
  });

  it("l'intercettazione \"proponi\" sta dopo mcp_reserve_tool_call e prima di tool.handler", () => {
    const iReserve = INDEX_TS.indexOf("mcp_reserve_tool_call");
    const iProponi = INDEX_TS.indexOf('ctx.livello === "proponi"');
    const iHandler = INDEX_TS.indexOf("const result = await tool.handler(admin, ctx, args);");
    expect(iReserve).toBeGreaterThan(-1);
    expect(iProponi).toBeGreaterThan(iReserve);
    expect(iHandler).toBeGreaterThan(iProponi);
  });

  it("l'intercettazione chiama agente_azione_coda, non tool.handler", () => {
    const blocco = INDEX_TS.slice(
      INDEX_TS.indexOf('ctx.livello === "proponi"'),
      INDEX_TS.indexOf("const result = await tool.handler(admin, ctx, args);"),
    );
    expect(blocco).toContain('admin.rpc("agente_azione_coda"');
    expect(blocco).not.toContain("tool.handler(");
  });

  it('il metodo interno "interno/agente_esegui" è controllato prima dell\'autenticazione normale', () => {
    const iMetodo = INDEX_TS.indexOf('method === "interno/agente_esegui"');
    const iAuthNormale = INDEX_TS.indexOf("Autenticazione: chiave API oppure token OAuth");
    expect(iMetodo).toBeGreaterThan(-1);
    expect(iAuthNormale).toBeGreaterThan(iMetodo);
    const blocco = INDEX_TS.slice(iMetodo, iAuthNormale);
    expect(blocco).toContain("segretoAgenteInternoValido(req)");
  });

  it("il segreto interno si confronta a tempo costante, non con ===", () => {
    const corpo = INDEX_TS.slice(INDEX_TS.indexOf("function segretoAgenteInternoValido"));
    expect(corpo.slice(0, corpo.indexOf("\n}") + 2)).toMatch(/confrontoCostante\(/);
  });

  it("l'esecuzione approvata ricostruisce ctx da mcp_oauth_grants, non dai valori salvati nella coda", () => {
    const corpo = INDEX_TS.slice(INDEX_TS.indexOf("async function eseguiAzioneInAttesa"));
    const fnCorpo = corpo.slice(0, corpo.indexOf("\n// ── OAuth 2.1"));
    expect(fnCorpo).toContain('.from("mcp_oauth_grants")');
    expect(fnCorpo).toMatch(/visibile\(ctx, tool\)/);
    expect(fnCorpo).toMatch(/negatoAllAttore\(ctx, tool\)/);
    expect(fnCorpo).toContain("tool.handler(admin, ctx, r.args)");
  });

  it("l'header del segreto combacia tra index.ts e la migrazione SQL (private.agente_azione_sveglia)", () => {
    const headerIndex = /x-mcp-agente-secret/i;
    expect(INDEX_TS).toMatch(headerIndex);
    expect(MIGRAZIONE).toMatch(headerIndex);
    expect(MIGRAZIONE).toContain("mcp_agente_internal_secret");
  });
});
