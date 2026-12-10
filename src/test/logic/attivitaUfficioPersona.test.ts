// «Crea un'attività per Giulia» (07/12/2026, Demo 2): Giulia c'è in azienda ma non
// in un ufficio, e il modello aveva indovinato l'ufficio «Acquisti». La risposta
// era «non la trovo»: ora dice perché, e se sta in un altro ufficio usa quello.
import { describe, expect, it } from "vitest";
import { preparaAttivitaUfficio } from "../../../supabase/functions/whatsapp-ai-processor/tools/operaio/crea_attivita_ufficio";

function db(tabelle: Record<string, unknown[]>) {
  return {
    from(t: string) {
      const q: Record<string, unknown> = {};
      for (const k of ["select", "eq", "in", "is", "order", "limit"]) q[k] = () => q;
      q.then = (ok: (v: unknown) => void) => ok({ data: tabelle[t] ?? [], error: null });
      return q;
    },
  };
}

const ctx = (tabelle: Record<string, unknown[]>) => ({
  supabase: db(tabelle), company_id: "c", user_id: "u", role_grants: ["attivita_ufficio.write"],
}) as never;

const base = {
  company_uffici: [{ id: "acq", nome: "Acquisti" }, { id: "amm", nome: "Amministrazione" }],
  profiles: [
    { id: "florin", first_name: "Florin", last_name: "Andriciuc", is_blocked: false },
    { id: "giulia", first_name: "Giulia", last_name: "Ufficio", is_blocked: false },
  ],
};
const args = { titolo: "Chiamare il fornitore delle piastrelle", ufficio: "Acquisti", responsabile: "Giulia" };

describe("attività all'ufficio per una persona", () => {
  it("persona in azienda ma in nessun ufficio: lo dice, con gli uffici veri", async () => {
    await expect(preparaAttivitaUfficio(ctx({ ...base, ufficio_membri: [{ ufficio_id: "acq", profile_id: "florin" }] }), args))
      .rejects.toThrow(/Giulia Ufficio non fa parte di nessun ufficio.*Acquisti, Amministrazione.*Personale → Uffici/);
  });
  it("ufficio indovinato male: se la persona sta in un altro ufficio, vale quello", async () => {
    const r = await preparaAttivitaUfficio(ctx({ ...base, ufficio_membri: [{ ufficio_id: "amm", profile_id: "giulia" }] }), args);
    expect(r).toMatchObject({ ufficio: "Amministrazione", ufficio_id: "amm", responsabile: "Giulia Ufficio", assegnatario_id: "giulia" });
  });
  it("nessuno con quel nome: lo dice", async () => {
    await expect(preparaAttivitaUfficio(ctx({ ...base, ufficio_membri: [] }), { ...args, responsabile: "Mirko" }))
      .rejects.toThrow(/Non trovo nessuno con questo nome in azienda/);
  });
});
