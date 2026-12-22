// Il conto proposto per le righe di una fattura ricevuta, col motivo e il grado di sicurezza (18/12/2026).
import { describe, expect, it } from "vitest";
import { CATEGORIE_DI_BASE, contoDallaDescrizione } from "@/lib/fatturazione/contoPerRiga";
import { proponiContiRighe, somiglianzaDescrizioni, type RigaClassificata } from "@/lib/fatturazione/propostaContoRiga";

const valido = (c: string) => CATEGORIE_DI_BASE.includes(c);
const riga = (chiave: string, descrizione: string) => ({ chiave, descrizione });
const passata = (fornitore: string, descrizione: string, conto: string, numeroFattura = "1", dataFattura = "2026-10-01"): RigaClassificata =>
  ({ fornitore, descrizione, conto, numeroFattura, dataFattura });
const proponi = (fornitore: string | null, storico: RigaClassificata[], righe: Array<{ chiave: string; descrizione: string }>) =>
  proponiContiRighe({ righe, fornitore, storico, valido, categorie: CATEGORIE_DI_BASE });

describe("conto proposto per riga: storico, conto abituale, descrizione", () => {
  // Un fornitore di calcestruzzo: il CLS è materia prima, l'autopompa un nolo.
  const calcestruzzi = [
    passata("CLS", "126 CLS RCK35 S4 XC1XC2", "materie_prime", "101", "2026-09-10"),
    passata("CLS", "80 CLS RCK30 S4", "materie_prime", "118", "2026-10-05"),
    passata("CLS", "CLS RCK 37 S5", "materie_prime", "131", "2026-11-02"),
    passata("CLS", "Additivo fluidificante", "materie_prime", "131", "2026-11-02"),
    // A mano, contro la regola delle parole (che direbbe noli): per questa azienda è un trasporto.
    passata("CLS", "POMPAGGIO AL MC AUTOPOMPA AB123CD", "trasporti", "118", "2026-10-05"),
  ];

  it("lo storico dello stesso fornitore vince sul conto abituale e sulla descrizione", () => {
    const out = proponi("CLS", calcestruzzi, [riga("1", "POMPAGGIO AL MC AUTOPOMPA EF456GH")]);
    // Il conto abituale del fornitore è materie prime (4 righe su 5), le parole dicono noli: decide la sua scelta.
    expect(out["1"]).toMatchObject({ conto: "trasporti", fonte: "storico_fornitore", sicurezza: "alta", numeroFattura: "118" });
  });

  it("fra più precedenti uguali cita la fattura più recente", () => {
    const out = proponi("CLS", calcestruzzi, [riga("1", "CLS RCK 40 S4")]);
    expect(out["1"]).toMatchObject({ conto: "materie_prime", fonte: "storico_fornitore", sicurezza: "alta", numeroFattura: "131" });
  });

  it("una descrizione molto simile dello stesso fornitore vale, con sicurezza media", () => {
    const storico = [passata("FERR", "SIGILLANTE ACRILICO BIANCO CARTUCCIA", "materiali_di_consumo", "77")];
    const out = proponi("FERR", storico, [riga("1", "SIGILLANTE ACRILICO GRIGIO CARTUCCIA 310 ML"), riga("2", "SIGILLANTE POLIURETANICO")]);
    expect(out["1"]).toMatchObject({ conto: "materiali_di_consumo", fonte: "storico_simile", sicurezza: "media", numeroFattura: "77" });
    // Una parola sola in comune non è «molto simile»: decide la descrizione.
    expect(out["2"]).toMatchObject({ fonte: "descrizione" });
    expect(somiglianzaDescrizioni("SIGILLANTE ACRILICO BIANCO CARTUCCIA", "SIGILLANTE ACRILICO GRIGIO CARTUCCIA 310 ML")).toBeCloseTo(0.6);
  });

  it("due righe simili con conti diversi: lo storico simile non decide", () => {
    const storico = [
      passata("FERR", "PANNELLO ISOLANTE EPS BIANCO", "materie_prime", "1"),
      passata("FERR", "PANNELLO ISOLANTE EPS GRIGIO", "materiali_di_consumo", "2"),
    ];
    const out = proponi("FERR", storico, [riga("1", "PANNELLO ISOLANTE EPS NERO")]);
    expect(out["1"]?.fonte).toBe("descrizione");
  });

  it("stessa riga, conti diversi: si propone solo una maggioranza di due su tre, e non è più sicura", () => {
    const due = [passata("F", "Spese Trasporto", "trasporti", "1"), passata("F", "Spese Trasporto", "materiali_di_consumo", "2")];
    // Uno a uno: lo storico non decide e non decidono nemmeno gli altri fornitori; restano le parole.
    expect(proponi("F", due, [riga("1", "Spese Trasporto")])["1"]).toMatchObject({ conto: "trasporti", fonte: "descrizione" });
    const tre = [...due, passata("F", "Spese Trasporto", "materiali_di_consumo", "3", "2026-11-20")];
    expect(proponi("F", tre, [riga("1", "Spese Trasporto")])["1"]).toMatchObject({ conto: "materiali_di_consumo", fonte: "storico_fornitore", sicurezza: "media", numeroFattura: "3" });
  });

  it("riga mai vista: il conto abituale del fornitore, col conteggio", () => {
    const out = proponi("CLS", calcestruzzi, [riga("1", "Fibre polipropileniche"), riga("2", "Noleggio vibratore")]);
    expect(out["1"]).toEqual({ conto: "materie_prime", fonte: "conto_abituale", sicurezza: "media", quante: 4, su: 5 });
    // Le parole della riga dicono altro (noli): il conto abituale resta la proposta, ma da verificare.
    expect(out["2"]).toMatchObject({ conto: "materie_prime", fonte: "conto_abituale", sicurezza: "bassa" });
  });

  it("il conto abituale vuole almeno tre righe e il 60%: sotto, non è una base seria", () => {
    const poche = [passata("F", "Voce uno", "utenze"), passata("F", "Voce due", "utenze")];
    expect(proponi("F", poche, [riga("1", "Prestazione varia")])).toEqual({});
    const sparse = [passata("F", "Voce uno", "utenze"), passata("F", "Voce due", "affitti"), passata("F", "Voce tre", "leasing"), passata("F", "Voce quattro", "utenze")];
    expect(proponi("F", sparse, [riga("1", "Prestazione varia")])).toEqual({});
  });

  it("fornitore nuovo: solo le parole della descrizione, e niente dove non dicono niente", () => {
    const out = proponi("NUOVO", calcestruzzi, [
      riga("1", "Trasporto materiale in cantiere"), riga("2", "Noleggio piattaforma aerea"), riga("3", "Smaltimento macerie"),
      riga("4", "Manodopera per posa"), riga("5", "Rif. documento 17220"), riga("6", "Riga ausiliaria contenente informazioni tecniche"),
    ]);
    expect(out["1"]).toEqual({ conto: "trasporti", fonte: "descrizione", sicurezza: "bassa" });
    expect(out["2"]?.conto).toBe("noli_attrezzature");
    expect(out["3"]?.conto).toBe("servizi_generali");
    expect(out["4"]?.conto).toBe("subappalti");
    // Nessuna base: la riga resta da classificare, non si inventa.
    expect(out["5"]).toBeUndefined();
    expect(out["6"]).toBeUndefined();
  });

  it("fornitore nuovo: la stessa riga degli altri fornitori vale se l'azienda l'ha sempre classificata così", () => {
    const out = proponi("NUOVO", calcestruzzi, [riga("1", "CLS RCK 37 S4 XC1 XC2")]);
    expect(out["1"]).toMatchObject({ conto: "materie_prime", fonte: "storico_azienda", sicurezza: "media" });
  });

  it("un conto che non si può più scegliere non si propone e non fa numero", () => {
    const storico = [passata("F", "VITE", "conto_cancellato"), passata("F", "DADO", "conto_cancellato"), passata("F", "RONDELLA", "conto_cancellato")];
    expect(proponi("F", storico, [riga("1", "VITE"), riga("2", "Prestazione varia")])).toEqual({ "1": { conto: "materiali_di_consumo", fonte: "descrizione", sicurezza: "bassa" } });
  });

  it("il conto del piano (contratto, fattura gemella) vince su tutto", () => {
    const out = proponiContiRighe({ righe: [riga("1", "CLS RCK 37")], fornitore: "CLS", storico: calcestruzzi, valido, categorie: CATEGORIE_DI_BASE, dalPiano: { "1": "conto:abc" } });
    expect(out["1"]).toEqual({ conto: "conto:abc", fonte: "piano", sicurezza: "media" });
  });

  it("la manodopera conta solo all'inizio della descrizione", () => {
    expect(contoDallaDescrizione("Manodopera specializzata ore 8")).toBe("subappalti");
    expect(contoDallaDescrizione("Fornitura pannelli compresa manodopera")).toBe("materie_prime");
  });
});
