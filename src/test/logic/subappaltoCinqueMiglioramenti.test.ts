import { beforeEach, describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { condizioniDellOrdine } from "@/lib/condizioni/perDocumento";
import { nomeDittaSquadra } from "@/lib/subappaltatori/nomeDitta";
import { prossimoPassoSubappalto, type ContrattoPasso } from "@/lib/subappaltatori/prossimoPasso";
import type { RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";
import { condizioniDocumento } from "@/lib/documentiOperativi/modello";
import type { AziendaDocumento, DocumentoOperativo } from "@/lib/documentiOperativi/modello";

const richiesta = (id: string, extra: object = {}) => ({
  id, ditta: `Ditta ${id}`, inviataIl: "2027-01-01",
  righe: [{ id: "a", ambito: "v:1", quantita: 2, descrizione: "Posa" }], ...extra,
}) as unknown as RichiestaDaLavorazioni;
const offerta = { offerta: { data: "2027-01-01", prezzi: { a: 10 } } };
const contratto = (firmato: boolean, stato = firmato ? "attivo" : "bozza"): ContrattoPasso => ({ id: "c", stato, firmato_il: firmato ? "2027-01-01" : null, numero_contratto: "CS-1" });
const libero = new Map([["v:1", 2]]);

describe("prossimo passo del subappalto", () => {
  it("segue offerta → contratto → firma → SAL", () => {
    expect(prossimoPassoSubappalto([], [], libero)).toBeNull();
    expect(prossimoPassoSubappalto([richiesta("1", { inviataIl: null })], [], libero)?.tipo).toBe("invia");
    expect(prossimoPassoSubappalto([richiesta("1")], [], libero)?.tipo).toBe("attendi");
    expect(prossimoPassoSubappalto([richiesta("1", offerta), richiesta("2", offerta)], [], libero)).toMatchObject({ tipo: "prepara-contratto", n: 2, richiestaId: "1" });
    expect(prossimoPassoSubappalto([], [contratto(false)], libero)).toMatchObject({ tipo: "firma", contrattoId: "c" });
    expect(prossimoPassoSubappalto([], [contratto(true)], libero)?.tipo).toBe("sal");
  });
  it("un'offerta persa, con il lavoro già dato a un'altra ditta, non chiede più niente", () => {
    expect(prossimoPassoSubappalto([richiesta("1", offerta)], [contratto(true)], new Map([["v:1", 0]]))?.tipo).toBe("sal");
    expect(prossimoPassoSubappalto([richiesta("1", offerta)], [], new Map())).toBeNull();
  });
  it("contratti chiusi e offerte già a contratto non contano", () => {
    expect(prossimoPassoSubappalto([richiesta("1", { ...offerta, contrattoId: "c" })], [contratto(true, "completato"), contratto(false, "risolto")], libero)).toBeNull();
  });
});

describe("nome della ditta", () => {
  it("vince la ragione sociale; senza anagrafica o per le squadre interne resta il nome della squadra", () => {
    expect(nomeDittaSquadra({ name: "Squadra sub", kind: "esterna", scheda: { ragione_sociale: " Edilizia Cedro " } })).toBe("Edilizia Cedro");
    expect(nomeDittaSquadra({ name: "Squadra sub", kind: "esterna", scheda: null })).toBe("Squadra sub");
    expect(nomeDittaSquadra({ name: "Interni", kind: "interna", scheda: { ragione_sociale: "X" } })).toBe("Interni");
    expect(nomeDittaSquadra(null)).toBeNull();
  });
});

describe("condizioni d'acquisto", () => {
  beforeEach(() => { rpc.mockReset(); rpc.mockResolvedValue({ data: [], error: null }); });
  const azienda = { id: "az", name: "Impresa" } as unknown as AziendaDocumento;
  it("non si leggono per la richiesta d'offerta di lavori, ma restano per la merce", async () => {
    expect(await condizioniDellOrdine({ tipo: "richiesta", riguardaLavori: true, numero: "S" } as DocumentoOperativo, azienda)).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    await condizioniDellOrdine({ tipo: "richiesta", numero: "R" } as DocumentoOperativo, azienda);
    await condizioniDellOrdine({ tipo: "materiali", numero: "O" } as DocumentoOperativo, azienda);
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("«Come rispondere» parla di lavori alla ditta e di merce al fornitore; il testo dell'azienda vince", () => {
    const base = { tipo: "richiesta", numero: "S-1", righe: [], destinatario: { nome: "X" } } as unknown as DocumentoOperativo;
    expect(condizioniDocumento({ ...base, riguardaLavori: true })).toContain("non ci impegna ad affidare i lavori");
    expect(condizioniDocumento({ ...base, riguardaLavori: true })).not.toMatch(/fornite|acquisto/);
    expect(condizioniDocumento(base)).toContain("non ci impegna all'acquisto");
    expect(condizioniDocumento({ ...base, riguardaLavori: true, clausole: { "non-impegna": { testo: "Testo mio" } } } as DocumentoOperativo)).toContain("Testo mio");
  });
});
