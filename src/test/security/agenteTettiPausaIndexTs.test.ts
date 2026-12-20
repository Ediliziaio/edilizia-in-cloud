/**
 * Interruttore generale e tetti per strumento/destinatario (P1-E, sezione 9),
 * migrazione 20290901662000_mcp_pausa_tetti_per_strumento.sql: tiene fermo che
 * index.ts passa tool_name/destinatario a mcp_reserve_tool_call, e che il
 * blocco della pausa, nella migrazione, stia PRIMA dell'eccezione super_admin
 * — altrimenti un collegamento del super_admin scoped a un'azienda in pausa
 * continuerebbe a lavorare, vanificando l'interruttore.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RADICE = join(__dirname, "../../..");
const INDEX_TS = readFileSync(join(RADICE, "supabase/functions/platform-mcp/index.ts"), "utf8");
const MIGRAZIONE = readFileSync(join(RADICE, "supabase/migrations/20290901662000_mcp_pausa_tetti_per_strumento.sql"), "utf8");

describe("tetti per strumento/destinatario e pausa generale: index.ts", () => {
  it("destinatarioDaArgs e tool.name sono passati a mcp_reserve_tool_call", () => {
    const inizio = INDEX_TS.indexOf('admin.rpc(lavoro ? "mcp_prenota_passo" : "mcp_reserve_tool_call"');
    expect(inizio).toBeGreaterThan(0);
    const blocco = INDEX_TS.slice(inizio, INDEX_TS.indexOf("if (reserveError)", inizio));
    const passi = readFileSync(join(RADICE, "supabase/migrations/20291216063007_mcp_lavori.sql"), "utf8");
    expect(passi).toMatch(/public\.mcp_reserve_tool_call\(p_kind,p_id,p_request_id,p_fingerprint,p_sensitive,p_scope,\s*p_company_id,p_actor_id,p_tool_name,p_destinatario\)/);
    expect(blocco).toContain("p_tool_name: tool.name");
    expect(blocco).toContain("p_destinatario: destinatarioDaArgs(args)");
  });

  it("destinatarioDaArgs è generico (non un solo strumento)", () => {
    expect(INDEX_TS).toMatch(/function destinatarioDaArgs/);
    const corpo = INDEX_TS.slice(INDEX_TS.indexOf("const CAMPI_DESTINATARIO"), INDEX_TS.indexOf("function destinatarioDaArgs") + 400);
    expect(corpo).toMatch(/"to"/);
    expect(corpo).toMatch(/"telefono"/);
  });
});

describe("tetti per strumento/destinatario e pausa generale: migrazione SQL", () => {
  it("la pausa azienda/piattaforma azzera v_actor PRIMA del controllo super_admin", () => {
    const corpo = MIGRAZIONE.slice(
      MIGRAZIONE.indexOf("CREATE OR REPLACE FUNCTION public.mcp_authorize_principal"),
      MIGRAZIONE.indexOf("CREATE OR REPLACE FUNCTION public.mcp_collegamenti_pausa_imposta"),
    );
    const iPausa = corpo.indexOf("v_actor := null");
    const iSuperAdmin = corpo.indexOf("has_role(v_actor, 'super_admin'");
    expect(iPausa).toBeGreaterThan(-1);
    expect(iSuperAdmin).toBeGreaterThan(iPausa);
  });

  it("mcp_collegamenti_pausa_imposta non è aperta ad anon né a chi non è admin/super_admin", () => {
    const corpo = MIGRAZIONE.slice(
      MIGRAZIONE.indexOf("CREATE OR REPLACE FUNCTION public.mcp_collegamenti_pausa_imposta"),
      MIGRAZIONE.indexOf("GRANT EXECUTE ON FUNCTION public.mcp_collegamenti_pausa_imposta"),
    );
    expect(corpo).toContain("mcp_e_admin_azienda(auth.uid(), p_company_id)");
    expect(corpo).toContain("has_role(auth.uid(), 'super_admin'");
    expect(MIGRAZIONE).toMatch(/REVOKE ALL ON FUNCTION public\.mcp_collegamenti_pausa_imposta\([^)]*\) FROM PUBLIC, anon/);
  });

  it("mcp_reserve_tool_call resta chiusa a service_role (mai PostgREST)", () => {
    expect(MIGRAZIONE).toMatch(
      /REVOKE ALL ON FUNCTION public\.mcp_reserve_tool_call\([^)]*\) FROM PUBLIC, anon, authenticated/,
    );
    expect(MIGRAZIONE).toMatch(/GRANT EXECUTE ON FUNCTION public\.mcp_reserve_tool_call\([^)]*\) TO service_role/);
  });

  it("i tetti sono solo su mcp_oauth_grants (le chiavi API non li hanno)", () => {
    expect(MIGRAZIONE).toContain("ALTER TABLE public.mcp_oauth_grants");
    expect(MIGRAZIONE).toContain("tetto_per_strumento");
    expect(MIGRAZIONE).toContain("tetto_destinatario_giorno");
    const corpoFunzione = MIGRAZIONE.slice(MIGRAZIONE.indexOf("CREATE FUNCTION public.mcp_reserve_tool_call"));
    expect(corpoFunzione).toMatch(/p_kind = 'oauth' and p_tool_name is not null/);
    expect(corpoFunzione).toMatch(/p_kind = 'oauth' and p_destinatario is not null/);
  });
});
