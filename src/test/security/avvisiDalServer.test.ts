import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Il server crea avvisi anche nelle aziende con permessi commerciali configurati; agli altri ruoli non si apre niente. */
const NOME = "avvisi_dal_server_aziende_configurate.sql";
const pubblicata = readdirSync("supabase/migrations").find((f) => f.endsWith(`_${NOME}`));
const percorso = pubblicata ? `supabase/migrations/${pubblicata}` : `supabase/migrations-pending/${NOME}`;

describe("avvisi creati dal server", () => {
  it("apre solo al service_role, senza toccare i permessi degli altri", () => {
    expect(existsSync(percorso)).toBe(true);
    const sql = readFileSync(percorso, "utf8");
    expect(sql).toContain("current_setting('role',true)='service_role' THEN RETURN private.commercial_raw_rpc_24005");
    expect(sql.match(/^GRANT .*$/gm)).toEqual([
      "GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_24005(uuid, uuid, text, text, text, text, uuid, text) TO service_role;",
    ]);
    expect(sql).toContain("RAISE EXCEPTION 'Testo da sostituire non trovato");
  });
});
