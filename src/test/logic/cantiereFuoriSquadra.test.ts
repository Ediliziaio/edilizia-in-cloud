// Cantieri non assegnati (07/12/2026): il bot propone il SOLO cantiere nominato, e solo
// se l'azienda lascia aggiungersi da sé quella persona.
import { describe, expect, it } from "vitest";
import { cantiereFuoriSquadraUnico, propostaFuoriSquadra } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/cantiereFuoriSquadra";

const ROSSI = { id: "3dcf1bef-7605-8802-9e25-8609a6a01d40", order_code: "ORD-2026-001", description: "Bagno", client_name: "Costruzioni Rossi Srl",
  indirizzo_lavori: "Via Manzoni 8, Roma", status: "in_corso", work_start_date: null as string | null, work_end_date: null as string | null, updated_at: "2026-12-01" };

function ctx(permesso: string, ordini: unknown[]) {
  const catena = (data: unknown[]) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "eq", "is", "or", "order", "limit", "in"]) q[m] = () => q;
    q.then = (ok: (v: unknown) => unknown) => ok({ data, error: null });
    return q;
  };
  return {
    kind: "operaio", user_id: "u1", company_id: "c1",
    supabase: {
      rpc: async (nome: string) => nome === "campo_puo_autoassegnarsi" ? { data: permesso, error: null as unknown } : { data: [] as unknown[], error: null as unknown },
      from: (t: string) => catena(t === "orders" ? ordini : []),
    },
  } as never;
}

describe("cantiere fuori squadra", () => {
  it("con la regola accesa propone il cantiere nominato, con il suo id", async () => {
    const p = await propostaFuoriSquadra(ctx("si", [ROSSI]), "via Manzoni");
    expect(p).toContain("NON_IN_SQUADRA");
    expect(p).toContain(ROSSI.id);
    expect(await cantiereFuoriSquadraUnico(ctx("si", [ROSSI]), "via Manzoni", [])).toMatchObject({ id: ROSSI.id, titolo: "ORD-2026-001" });
  });
  it("con la regola spenta non cerca e lascia il flusso di sempre", async () => {
    expect(await propostaFuoriSquadra(ctx("solo_ufficio", [ROSSI]), "via Manzoni")).toBeNull();
    expect(await cantiereFuoriSquadraUnico(ctx("solo_ufficio", [ROSSI]), "via Manzoni", [])).toBeNull();
  });
  it("solo i capi: lo dice, senza mostrare cantieri", async () => {
    const p = await propostaFuoriSquadra(ctx("solo_capi", [ROSSI]), "via Manzoni");
    expect(p).toContain("solo i capisquadra");
    expect(p).not.toContain("Manzoni");
  });
  it("un cantiere già suo non è «fuori squadra»", async () => {
    expect(await cantiereFuoriSquadraUnico(ctx("si", [ROSSI]), "via Manzoni", [ROSSI.id])).toBeNull();
  });
  it("più commesse corrispondenti: nessuna scelta automatica", async () => {
    expect(await cantiereFuoriSquadraUnico(ctx("si", [ROSSI, { ...ROSSI, id: "x2", order_code: "ORD-2" }]), "Rossi", [])).toBeNull();
  });
});

describe("cantiere detto con una frase intera", () => {
  it("«Marchetti viale Europa 22 Bergamo» trova la commessa che contiene più parole", async () => {
    const { cercaCantiereNominato } = await import("../../../supabase/functions/whatsapp-ai-processor/tools/shared/cantiereFuoriSquadra");
    const marchetti = { ...ROSSI, id: "m1", order_code: "ORD-2026-037", client_name: "Nicola Marchetti", indirizzo_lavori: "Viale Europa 22, Bergamo" };
    const altro = { ...ROSSI, id: "b2", order_code: "ORD-2026-040", client_name: "Bianchi", indirizzo_lavori: "Via Roma 1, Bergamo" };
    // Il finto database restituisce entrambe a ogni ricerca: decide il punteggio, non il filtro.
    const trovati = await cercaCantiereNominato(ctx("si", [marchetti, altro]), "Marchetti viale Europa 22 Bergamo");
    expect(trovati.map((c) => c.id)).toEqual(["m1"]);
  });
});
