import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { statiDocumenti } from "@/lib/personale/statiDocumenti";

/**
 * Un corso rinnovato non è più «scaduto» (22/12/2026). Su un'azienda vera: 91 scaduti, 72 già rinnovati, 367 avvisi in
 * un mese alla stessa persona. I titoli delle prove sono quelli che scrivono davvero le aziende.
 */
let n = 0;
const doc = (titolo: string | null, data_scadenza: string | null, altro: Record<string, unknown> = {}) =>
  ({ id: `d${++n}`, hr_profilo_id: "marco", categoria: "corso_sicurezza", titolo, data_scadenza, alert_giorni_prima: 30, ...altro });
const statoDi = (vecchio: ReturnType<typeof doc>, ...altri: ReturnType<typeof doc>[]) => statiDocumenti([vecchio, ...altri]).get(vecchio.id)!;

describe("documenti già rinnovati", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-22T10:00:00")); });
  afterEach(() => { vi.useRealTimers(); });

  it("l'aggiornamento prende il posto del corso vecchio, anche se si chiama in un altro modo", () => {
    for (const [prima, dopo] of [
      ["Preposto", "Aggiornamento preposto"],
      ["Ponteggi (PiMUS)", "Aggiornamento ponteggi"],
      ["Ponteggi (PiMUS) per lavoratori e preposti", "Aggiornamento ponteggi"],
      ["Aggiornamento lavoratori rischio alto", "Aggiornamento lavoratori (quinquennale)"],
      ["Formazione specifica rischio alto", "Aggiornamento lavoratori rischio alto"],
      ["Addetto antincendio rischio medio", "Aggiornamento addetto antincendio livello 2"],
      ["Aggiornamento gru a torre rotazione in alto", "Gru a torre (rotazione alta e bassa)"],
      ["Primo soccorso e rianimazione cardiopolmonare di base", "Aggiornamento primo soccorso gruppo B/C"],
    ]) {
      const nuovo = doc(dopo, "2030-07-21");
      expect(statoDi(doc(prima, "2025-06-23"), nuovo), prima).toEqual({ stato: "sostituito", sostituitoDa: nuovo });
    }
  });

  it("visita, Unilav, permesso di soggiorno e documento d'identità: vale l'ultimo", () => {
    const visita = doc("Giudizio di idoneità alla mansione", "2026-11-02", { categoria: "idoneita" });
    expect(statoDi(visita, doc("Scadenza visita medica", "2027-10-25", { categoria: "visita_medica" })).stato).toBe("sostituito");
    const assunzione = doc("Unilav di assunzione", "2026-08-21", { categoria: "unilav" });
    expect(statoDi(assunzione, doc("Unilav di proroga n. 2", "2027-02-19", { categoria: "unilav" })).stato).toBe("sostituito");
    const permesso = doc("Permesso di soggiorno", "2026-07-31", { categoria: "altro" });
    expect(statoDi(permesso, doc(null, "2028-07-31", { categoria: "permesso_soggiorno" })).stato).toBe("sostituito");
    const carta = doc("Carta d'identità", "2025-06-20", { categoria: "documento_identita" });
    expect(statoDi(carta, doc("Documento d'identità + T.S.", "2035-06-20", { categoria: "documento_identita" })).stato).toBe("sostituito");
    expect(statoDi(carta, doc("Patente B", "2035-06-20", { categoria: "documento_identita" })).stato).toBe("scaduto");
  });

  it("nel dubbio resta scaduto, e dice quale potrebbe essere il rinnovo", () => {
    for (const [prima, dopo] of [
      ["Aggiornamento primo soccorso gruppo A", "Aggiornamento primo soccorso gruppo B/C"],
      ["Antincendio livello 3", "Antincendio livello 2"],
      ["Aggiornamento gru a torre rotazione in alto", "Aggiornamento gru a torre"],
      ["Gru a torre e gru su autocarro", "Aggiornamento gru a torre"],
      ["Lavori in quota e DPI III categoria", "Corso lavori in quota"],
      ["Corso sicurezza alto rischio", "Formazione specifica lavoratori"],
    ]) {
      const nuovo = doc(dopo, "2030-07-21");
      expect(statoDi(doc(prima, "2025-06-23"), nuovo), prima).toEqual({ stato: "scaduto", forseDa: nuovo });
    }
  });

  it("due corsi diversi coprono insieme quello che ne teneva due", () => {
    const vecchio = doc("Gru a torre e gru su autocarro", "2014-12-18");
    expect(statoDi(vecchio, doc("Aggiornamento gru a torre", "2030-07-18"), doc("Aggiornamento gru su autocarro", "2030-07-19")).stato).toBe("sostituito");
  });

  it("non c'entrano: un altro corso, un'altra persona, un archiviato, una data uguale o prima, nessuna data", () => {
    const vecchio = doc("Aggiornamento gru su autocarro", "2025-07-29");
    for (const altro of [
      doc("Gru mobili semoventi con braccio telescopico", "2030-01-01"),
      doc("Aggiornamento gru su autocarro", "2030-01-01", { hr_profilo_id: "luca" }),
      doc("Aggiornamento gru su autocarro", "2030-01-01", { archiviato: true }),
      doc("Aggiornamento gru su autocarro", "2025-07-29"),
      doc("Aggiornamento gru su autocarro", "2020-03-11"),
      doc("Aggiornamento gru su autocarro", null),
    ]) expect(statoDi(vecchio, altro)).toEqual({ stato: "scaduto" });
    // Un titolo che non dice niente non fa sparire uno scaduto.
    expect(statoDi(doc("Attestato", "2025-01-01"), doc("Corso", "2030-01-01"))).toEqual({ stato: "scaduto" });
    expect(statoDi(doc(null, "2025-01-01"), doc(null, "2030-01-01"))).toEqual({ stato: "scaduto" });
  });

  it("l'ultimo della fila resta da rifare: di tre RLS scaduti ne rimane uno", () => {
    const fila = [doc("RLS", "2019-01-19"), doc("Aggiornamento RLS", "2024-12-20"), doc("Aggiornamento RLS", "2026-12-18")];
    const stati = statiDocumenti(fila);
    expect(fila.map((d) => stati.get(d.id)!.stato)).toEqual(["sostituito", "sostituito", "scaduto"]);
  });

  it("chi vale ancora resta valido anche se c'è già il rinnovo; chi sta per scadere no", () => {
    const nuovo = doc("Aggiornamento preposto", "2030-01-01");
    expect(statoDi(doc("Preposto", "2028-01-01"), nuovo)).toEqual({ stato: "valido" });
    expect(statoDi(doc("Preposto", "2027-01-05"), nuovo).stato).toBe("sostituito");
  });

  it("gli avvisi automatici usano la stessa regola e leggono tutti i documenti", () => {
    const f = readFileSync("supabase/functions/hr-check-scadenze/index.ts", "utf8");
    expect(f).toContain('from "../_shared/documentiSostituiti.ts"');
    expect(f).toContain("if (sostituzioni.get(d.id)?.certa) return false;");
    expect(f).toContain('.order("id").range(da, da + 999)');
  });
});
