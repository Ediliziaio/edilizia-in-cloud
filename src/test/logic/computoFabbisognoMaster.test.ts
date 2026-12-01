/**
 * Master computo→fabbisogno, 24 casi sintetici via API applicative esistenti.
 * Nessun OCR/provider/DB: 15 verifica identità sorgente nel motore puro;
 * 23 verifica retry/CAS del piano risorse, 24 isolamento del relativo lettore.
 * Questi tre casi NON attestano persistenza materiali, RLS o elaborazione E2E.
 */
import { describe, expect, it, vi } from "vitest";
import { generaDistinta, type VoceComputo, type Scomposizione } from "@/lib/distinta/generaDistinta";
import { interpretaVoce } from "@/lib/distinta/interpretaVoce";
import { classificaServizio } from "@/lib/distinta/serviziComputo";
import { collegaMateriali, convertiInConfezioni, prezzoRiga, rigaDaSalvare, type ArticoloCatalogo, type MaterialeCollegato } from "@/lib/distinta/collegaArticoli";
import { pianoAcquisti, type ContestoAcquisti } from "@/lib/distinta/pianoAcquisti";
import { confrontaRevisione } from "@/lib/distinta/revisioneComputo";
import { catalogoComeScomposizioni } from "@/lib/distinta/scomposizioniStandard";
import { leggiPianoRisorse, proponiRisorseComputo, type PianoRisorse } from "@/lib/distinta/proposteRisorseComputo";
import { salvaPianoRisorse } from "@/lib/distinta/salvaPianoRisorse";

const voce = (id: string, descrizione: string, quantita = 100, unita = "mq", extra: Partial<VoceComputo> = {}): VoceComputo => ({
  id, descrizione_breve: descrizione, quantita, unita_misura: unita, ...extra,
});
const ricetta = (id: string, parola: string, componenti: Scomposizione["componenti"], unita = "mq"): Scomposizione => ({
  id, nome: `Distinta verificata sintetica ${id}`, attiva: true, parole_chiave: [parola], unita_misura: unita, componenti,
});
const componente = (descrizione: string, unita: string, quantita: number, sfrido = 0, articolo?: string) => ({
  descrizione, unita_misura: unita, quantita_per_unita: quantita, sfrido_percentuale: sfrido, article_template_id: articolo ?? null,
});
const pavimento = ricetta("bom-pavimento", "pavimento", [componente("Piastrelle gres", "mq", 1, 10), componente("Collante cementizio verificato", "kg", 4)]);
const cartongesso = ricetta("bom-parete", "cartongesso", [
  { ...componente("Lastra cartongesso", "mq", 2), specifiche: "12,5 mm; una lastra per faccia, due facce" },
  { ...componente("Montante C", "m", 2), specifiche: "50 mm; interasse 0,60 m" },
  componente("Guida U", "m", 0.8), componente("Viti per lastra", "pz", 30),
]);
const genera = (voci: VoceComputo[], scomposizioni: Scomposizione[] = []) => generaDistinta({ voci, scomposizioni });
const collega = (voci: VoceComputo[], scomposizioni: Scomposizione[] = [], articoli: ArticoloCatalogo[] = []) =>
  collegaMateriali(genera(voci, scomposizioni).righe, { articoli, listini: [], giaUsati: [] });
const contesto = (extra: Partial<ContestoAcquisti> = {}): ContestoAcquisti => ({
  magazzino: [], esistenti: [], coperture: [], fasi: [], fornitori: [], ...extra,
});
const ambito = { companyId: "azienda-sintetica-A", orderId: "commessa-sintetica-A", computoId: "computo-sintetico-A", userId: "utente-sintetico-A" };
const materialiQuantita = (righe: MaterialeCollegato[]) => righe.reduce((s, r) => s + r.quantita_calcolata, 0);

describe("Master computo→fabbisogno: aspettative indipendenti dai risultati del motore", () => {
  it("01 pratiche edilizie: servizio consultabile e nessun materiale", () => {
    const v = voce("s01", "Pratiche edilizie e asseverazione", 1, "a corpo");
    const r = genera([v]);
    expect(r.righe).toHaveLength(0);
    expect(r.escluse.map(x => x.voce_id)).toContain(v.id);
    expect(interpretaVoce(v).nature).toContain("prestazione");
  });

  it("02 sola manodopera: nessun prodotto acquistabile anche se cita il materiale", () => {
    const v = voce("s02", "Sola manodopera per pavimento", 16, "h");
    expect(genera([v], [pavimento]).righe).toHaveLength(0);
    expect(interpretaVoce(v).nature).toContain("manodopera");
  });

  it("03 demolizione pavimenti: la ricetta aziendale non prevale sull'esclusione esplicita", () => {
    const v = voce("s03", "Demolizione pavimento esistente", 100);
    const r = genera([v], [pavimento]);
    expect(r.righe).toHaveLength(0);
    expect(r.escluse.map(x => x.voce_id)).toContain(v.id);
  });

  it("04 cemento esplicito: quantità e unità documentali restano tracciate", () => {
    const v = voce("s04", "Fornitura di cemento CEM II in sacchi da 25 kg", 16, "sacco");
    const [r] = genera([v]).righe;
    expect(r).toBeDefined();
    expect(r.unita_misura).toMatch(/sacc|kg/);
    // Se il sistema normalizza in kg, deve applicare il formato esplicito senza perdere l'origine.
    expect(r.quantita_netta).toBe(r.unita_misura === "kg" ? 400 : 16);
    expect(r.origini.some(o => o.tipo === "computo" && o.voce_id === v.id && o.quantita_voce === 16)).toBe(true);
  });

  it("05 posa e materiale committente: non acquistare il pavimento per keyword della distinta", () => {
    const v = voce("s05", "Posa di pavimento in piastrelle fornite dal committente; collante escluso", 100);
    expect(genera([v], [pavimento]).righe).toHaveLength(0);
    expect(interpretaVoce(v).nature).toContain("fornitura_committente");
  });

  it("06 fornitura e posa: due materiali verificati, prezzo di lavorazione mai prezzo di articolo", () => {
    const v: VoceComputo & { prezzo_unitario_computo: number; importo: number } = {
      ...voce("s06", "Fornitura e posa di pavimento gres", 100), prezzo_unitario_computo: 90, importo: 9000,
    };
    const r = collega([v], [pavimento]);
    expect(r).toHaveLength(2);
    expect(r.find(x => x.descrizione === "Piastrelle gres")?.quantita_netta).toBe(100);
    expect(r.find(x => x.descrizione === "Collante cementizio verificato")?.quantita_netta).toBe(400);
    expect(r.map(prezzoRiga)).toEqual([null, null]);
    expect(r.map(rigaDaSalvare).every(x => x.purchase_price == null)).toBe(true);
    expect(v.importo).toBe(9000);
  });

  it("07 cartongesso con distinta verificata: quantità e provenienza complete", () => {
    const v = voce("s07", "Parete cartongesso h 3 m, due facce, uno strato per faccia, montanti interasse 60 cm", 20);
    const r = genera([v], [cartongesso]).righe;
    expect(r).toHaveLength(4);
    expect(r.find(x => x.descrizione === "Lastra cartongesso")?.quantita_netta).toBe(40);
    expect(r.find(x => x.descrizione === "Montante C")?.quantita_netta).toBe(40);
    expect(r.find(x => x.descrizione === "Guida U")?.quantita_netta).toBe(16);
    expect(r.find(x => x.descrizione === "Viti per lastra")?.quantita_netta).toBe(600);
    expect(r.every(x => x.scomposizione_id === cartongesso.id && x.origini.some(o => o.tipo === "computo" && o.voce_id === v.id))).toBe(true);
  });

  it("08 cartongesso senza stratigrafia: la libreria propone ma non abilita acquisti certi", () => {
    const v = voce("s08", "Realizzazione parete in cartongesso", 20);
    const distinta = generaDistinta({ voci: [v], scomposizioni: [], riserva: catalogoComeScomposizioni() });
    const materiali = collegaMateriali(distinta.righe, { articoli: [], listini: [], giaUsati: [] });
    expect(materiali.length).toBeGreaterThan(0);
    expect(materiali.every(x => x.verifica_acquisto?.stato === "da_verificare")).toBe(true);
    expect(pianoAcquisti(materiali, contesto()).every(x => x.nuovoOrdine === null)).toBe(true);
  });

  it("09 noleggio ponteggio: nolo senza acquisto implicito del ponteggio", () => {
    const v = voce("s09", "Noleggio ponteggio per 3 mesi", 120, "mq");
    expect(genera([v]).righe).toHaveLength(0);
    expect(classificaServizio(v)?.tipo).toBe("nolo");
  });

  it("10 trasporto e smaltimento macerie: nessun acquisto dai materiali di risulta", () => {
    const v = voce("s10", "Trasporto e conferimento materiali di risulta e macerie a discarica", 10, "mc");
    expect(genera([v]).righe).toHaveLength(0);
    expect(interpretaVoce(v).esito).toBe("servizio");
  });

  it("11 serramento completo: accessori inclusi non diventano maniglie aggiuntive", () => {
    const r = genera([voce("s11", "Fornitura di serramento completo, comprese maniglie, cerniere e guarnizioni", 2, "cad")]).righe;
    expect(r).toHaveLength(1);
    expect(r[0].quantita_calcolata).toBe(2);
    expect(r[0].descrizione).toMatch(/serramento/i);
  });

  it("12 righe compatibili: aggregazione al totale e riferimenti di entrambe le fonti", () => {
    const r = genera([voce("s12a", "Fornitura di cemento CEM II", 40, "kg"), voce("s12b", "Fornitura di cemento CEM II", 60, "kg")]).righe;
    expect(r).toHaveLength(1);
    expect(r[0].quantita_calcolata).toBe(100);
    expect(r[0].origini.flatMap(o => o.tipo === "computo" ? [o.voce_id] : []).sort()).toEqual(["s12a", "s12b"]);
  });

  it("13 lastre simili con spessori diversi: nessuna aggregazione né abbinamento tecnico scorretto", () => {
    const righe = genera([voce("s13a", "Fornitura di lastra cartongesso spessore 12,5 mm", 10), voce("s13b", "Fornitura di lastra cartongesso spessore 15 mm", 15)]).righe;
    expect(righe).toHaveLength(2);
    expect(righe.map(r => r.quantita_calcolata).sort((a, b) => a - b)).toEqual([10, 15]);
    const [m] = collegaMateriali([righe[0]], { articoli: [{ id: "lastra-15", name: "Lastra cartongesso spessore 15 mm", unit_of_measure: "mq" }], listini: [], giaUsati: [] });
    expect(m.collegamento).toBeNull();
  });

  it("14 quantità OCR dubbia: verifica propagata e nessun acquisto automatico", () => {
    const r = collega([voce("s14", "Fornitura di cemento CEM II", 80, "kg", { avvisi_acquisto: ["Quantità OCR dubbia: 8 oppure 80 kg"] })]);
    expect(r[0].verifica_acquisto?.stato).toBe("da_verificare");
    expect(pianoAcquisti(r, contesto())[0].daComprare).toBeNull();
    expect(rigaDaSalvare(r[0]).origini.every(o => o.verifica_acquisto?.stato === "da_verificare")).toBe(true);
  });

  it("15 ricaricamento della stessa identità sorgente: nessuna quantità duplicata nel motore puro", () => {
    const v = voce("s15", "Fornitura di cemento CEM II", 100, "kg");
    const singolo = genera([v]);
    const ripetuto = genera([v, structuredClone(v)]);
    expect(ripetuto.righe.map(r => r.quantita_calcolata)).toEqual(singolo.righe.map(r => r.quantita_calcolata));
    expect(ripetuto.righe[0].origini).toHaveLength(1);
  });

  it("16 revisione già ordinata: differenza esplicita e nessuna mutazione di ordini o scelta confermata", () => {
    const [prima] = collega([voce("s16", "Fornitura di cemento CEM II", 100, "kg")]);
    const esistenti = [{ id: "articolo-commessa", chiave_materiale: prima.chiave, stock_item_id: null as string | null, name: prima.descrizione,
      quantita_calcolata: 100, origini: structuredClone(prima.origini), unita_misura: "kg" }];
    const ordine = { id: "oda-riga", order_item_id: "articolo-commessa", quantity: 100, quantity_received: 40, unit_of_measure: "kg",
      purchase_orders: { id: "oda", oda_number: "SYN-ODA", status: "confermato" } };
    const snapshot = structuredClone({ esistenti, ordine });
    const nuove = collega([voce("s16", "Fornitura di cemento CEM II", 120, "kg")]);
    expect(confrontaRevisione(nuove, esistenti)).toEqual([expect.objectContaining({ tipo: "quantita_cambiata", prima: 100, ora: 120, order_item_id: "articolo-commessa" })]);
    expect(pianoAcquisti(nuove, contesto({ esistenti, coperture: [ordine] }))[0].daComprare).toBe(20);
    expect({ esistenti, ordine }).toEqual(snapshot);
  });

  it("17 voci alternative: nessun ordine automatico per entrambe senza scelta", () => {
    const r = collega([voce("s17a", "Fornitura di piastrelle gres opzione A in alternativa alla B", 100), voce("s17b", "Fornitura di piastrelle gres opzione B in alternativa alla A", 100)]);
    expect(r.length).toBeGreaterThan(0);
    expect(pianoAcquisti(r, contesto()).every(x => x.nuovoOrdine === null || x.nuovoOrdine === 0)).toBe(true);
  });

  it("18 quantità a corpo senza distinta: nessuna quantità fisica inventata", () => {
    const v = voce("s18", "Fornitura e posa di pavimento a corpo senza dettaglio", 1, "a corpo", { a_corpo: true });
    expect(genera([v]).righe).toHaveLength(0);
  });

  it("19 riepilogo e dettaglio: una ricetta non trasforma il riepilogo in una seconda fornitura", () => {
    const bom = ricetta("bom-cemento", "cemento", [componente("Cemento CEM II", "kg", 1)], "kg");
    const r = genera([voce("s19d", "Fornitura di cemento CEM II", 100, "kg"), voce("s19r", "Riepilogo cemento CEM II già incluso nelle righe di dettaglio", 100, "kg")], [bom]);
    expect(r.righe.reduce((s, x) => s + x.quantita_netta, 0)).toBe(100);
    expect(r.righe.flatMap(x => x.origini).every(o => o.tipo !== "computo" || o.voce_id !== "s19r")).toBe(true);
  });

  it("20 riserva altra commessa: soltanto la quantità libera copre questo fabbisogno", () => {
    const [m] = collega([voce("s20", "Fornitura di cemento CEM II", 100, "kg")]);
    const c = contesto({ magazzino: [{ id: "lotto", name: m.descrizione, unita_misura: "kg", quantity_available: 20 }] });
    const snapshot = structuredClone(c);
    const [p] = pianoAcquisti([m], c);
    expect(p.daMagazzino).toBe(20);
    expect(p.daComprare).toBe(80);
    expect(c).toEqual(snapshot); // Importazione/piano sono proposte: nessun movimento fisico.
  });

  it("21 esempio verificato: 110mq→77confezioni1,44 e 400kg→16sacchi25, sfridi separati", () => {
    const r = collega([voce("s21", "Fornitura e posa di pavimento gres", 100)], [pavimento]);
    const gres = r.find(x => x.descrizione === "Piastrelle gres")!;
    const colla = r.find(x => x.descrizione === "Collante cementizio verificato")!;
    expect(gres.quantita_netta).toBe(100); expect(gres.quantita_calcolata).toBe(110);
    expect(colla.quantita_netta).toBe(400); expect(colla.quantita_calcolata).toBe(400);
    const pacchi = convertiInConfezioni(110, "mq", { tipo: "articolo", id: "gres-pack", nome: "Piastrelle gres confezione 1,44 m²", fonte: "scelto", unita: "confezione", prezzo: null, supplier_id: null });
    expect(pacchi).toMatchObject({ quantita: 77, contenuto: 1.44 });
    expect(pacchi!.quantita * pacchi!.contenuto).toBeCloseTo(110.88, 6);
    expect(convertiInConfezioni(400, "kg", { tipo: "articolo", id: "colla-pack", nome: "Collante sacco 25 kg", fonte: "scelto", unita: "sacco", prezzo: null, supplier_id: null })).toMatchObject({ quantita: 16, contenuto: 25 });
  });

  it("22 catalogo senza corrispondenze: fabbisogno tecnico conservato, nessun articolo inventato", () => {
    const v = voce("s22", "Fornitura di tubo speciale Ø37 mm", 12, "m");
    const r = collega([v]);
    expect(r).toHaveLength(1); expect(materialiQuantita(r)).toBe(12);
    expect(r[0].collegamento).toBeNull(); expect(r[0].article_template_id).toBeNull();
    expect(r[0].candidati).toEqual([]);
    expect(rigaDaSalvare(r[0]).origini.some(o => o.tipo === "computo" && o.voce_id === v.id)).toBe(true);
  });

  it("23 interruzione e retry: CAS piano risorse preserva archivio e non duplica proposte", async () => {
    const proposte = proponiRisorseComputo([voce("s23", "Noleggio ponteggio per 3 mesi", 100, "mq")]);
    expect(proposte).toHaveLength(1);
    let raw: Record<string, unknown> = { altro_dato: "preservato" }; let versione = "v0";
    const scrivi = vi.fn(async (next: Record<string, unknown>, expected: string | null): Promise<boolean> => {
      if (scrivi.mock.calls.length === 1) return false; // Interruzione/CAS: nessuna write conclusa.
      if (expected !== versione) return false;
      raw = structuredClone(next); versione = "v1"; return true;
    });
    const archivio = { leggi: async () => ({ raw, updated_at: versione }), scrivi };
    const salvato = await salvaPianoRisorse(archivio, ambito, 0, proposte);
    expect(scrivi).toHaveBeenCalledTimes(2);
    expect(salvato.proposte).toHaveLength(1); expect(raw.altro_dato).toBe("preservato");
    await expect(salvaPianoRisorse(archivio, ambito, 0, proposte)).rejects.toThrow(/altra sessione|modificat/i);
    expect((raw._piano_risorse_v1 as PianoRisorse).proposte).toHaveLength(1);
  });

  it("24 file/piano di altra azienda: il lettore rifiuta l'ambito incompatibile", () => {
    const piano: PianoRisorse = { versione: 1, revisione: 1, company_id: ambito.companyId, order_id: ambito.orderId,
      computo_id: ambito.computoId, salvato_il: "2026-12-01T10:00:00Z", salvato_da: ambito.userId, proposte: [] };
    expect(() => leggiPianoRisorse({ _piano_risorse_v1: piano }, { ...ambito, companyId: "azienda-sintetica-B" })).toThrow(/non appartiene/i);
    expect(leggiPianoRisorse({ _piano_risorse_v1: piano }, ambito)?.company_id).toBe(ambito.companyId);
  });
});
