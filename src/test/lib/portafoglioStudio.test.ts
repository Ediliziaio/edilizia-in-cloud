import { describe, expect, it } from "vitest";
import { periodoDaCodice, type RigaChiusura } from "@/lib/commercialista/chiusuraPeriodo";
import { aziendeOggi } from "@/lib/commercialista/oggiStudio";
import { nellaVista, righePortafoglio, vistaValida } from "@/lib/commercialista/portafoglioStudio";
import type { VoceScadenzario } from "@/lib/commercialista/scadenzarioStudio";

const oggi = "2026-12-17";
const mese = periodoDaCodice("2026-11", new Date(2026, 11, 17))!;
const chiusura = (company_id: string, c: Partial<RigaChiusura> = {}): RigaChiusura => ({ company_id, emesse: 1, ricevute: 1, bozze: 0, scartate: 0, da_contabilizzare: 0, senza_importi: 0, possibili_doppioni: 0,
  iva_periodicita: null, iva_regime: null, lipe_confermate: 0, lipe_inviate: 0, mesi_chiusi_azienda: 0, stato: "aperta", controlli: [], nota: null, fotografia: null, chiusa_da: null, chiusa_il: null, revisione: 1, ...c });
const voce = (company_id: string, scadenza: string, titolo: string, stato: VoceScadenzario["stato"] = "da_fare") => ({ company_id, scadenza, titolo, stato, chiave: titolo, tipo: "attivita" } as unknown as VoceScadenzario);

describe("Portafoglio dello studio", () => {
  const tuttiFatti = chiusura("pronta", { controlli: ["banca", "documenti_ricevuti", "f24", "prima_nota", "registri_iva"] });
  const scadenze = [voce("a", "2026-12-10", "Vecchia"), voce("a", "2026-12-30", "Dopo"), voce("a", "2026-12-20", "Prima"), voce("a", "2026-12-18", "Fatta", "fatto")];
  const inAttesa = [{ company_id: "b" }, { company_id: "b" }];
  const priorita = aziendeOggi({ oggi, nomi: new Map(), scadenze, quadro: [], chiusure: [], inAttesa });
  const righe = righePortafoglio({ oggi, mese, chiusure: [chiusura("a"), tuttiFatti], scadenze, priorita, inAttesa });

  it("prossima scadenza: la prima aperta da oggi in poi; le scadute stanno nella priorità", () => {
    expect(righe.get("a")?.prossima?.titolo).toBe("Prima");
    expect(righe.get("a")?.priorita?.motivi[0].testo).toBe("1 attività scaduta");
    expect(righe.get("a")?.mese?.testo).toBe("Da lavorare");
  });

  it("le viste: mie, attendo il cliente, pronte per il controllo", () => {
    const pronta = righe.get("pronta");
    // Le spunte di prima valgono come controlli verificati: cinque su cinque, pronta da chiudere.
    expect(pronta?.mese).toMatchObject({ situazione: "pronta", fatti: 5, totale: 5, testo: "Pronto da chiudere" });
    expect(nellaVista("controllo", { stato: "active", responsabile: null, io: "io", riga: pronta })).toBe(true);
    expect(nellaVista("controllo", { stato: "active", responsabile: null, io: "io", riga: righe.get("a") })).toBe(false);
    expect(nellaVista("attendo", { stato: "active", responsabile: null, io: "io", riga: righe.get("b") })).toBe(true);
    expect(nellaVista("attendo", { stato: "invited", responsabile: null, io: "io", riga: undefined })).toBe(true);
    expect(nellaVista("attendo", { stato: "active", responsabile: null, io: "io", riga: righe.get("a") })).toBe(false);
    expect(nellaVista("mie", { stato: "active", responsabile: "io", io: "io", riga: undefined })).toBe(true);
    // Senza sapere chi guarda, «mie» non prende niente invece che tutto.
    expect(nellaVista("mie", { stato: "active", responsabile: null, io: undefined, riga: undefined })).toBe(false);
    expect(vistaValida("inventata")).toBe("");
  });

  it("la revisione per controlli decide le viste: da verificare → controllo, in attesa dell'impresa → attendo", () => {
    const riga = (controllo: string, stato: string) => ({ company_id: "a", controllo, stato, assegnato_a: null, motivo: null, verificato_da: null, verificato_il: null, fonti: null, sollecitato_il: null, revisione: 1, aggiornato_da: null, aggiornato_il: null }) as never;
    const conRevisione = righePortafoglio({ oggi, mese, chiusure: [chiusura("a")], scadenze: [], priorita: [], inAttesa: [], revisione: [riga("banca", "da_verificare"), riga("f24", "attesa_impresa"), riga("prima_nota", "non_applicabile")] });
    const a = conRevisione.get("a");
    expect(a?.mese).toMatchObject({ situazione: "da_lavorare", fatti: 1, totale: 5, daVerificare: 1, attesaImpresa: 1 });
    expect(nellaVista("controllo", { stato: "active", responsabile: null, io: "io", riga: a })).toBe(true);
    expect(nellaVista("attendo", { stato: "active", responsabile: null, io: "io", riga: a })).toBe(true);
  });
});
