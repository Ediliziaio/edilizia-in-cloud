import { describe, expect, it } from "vitest";
import {
  anniResidui,
  anniSorveglianza,
  beneRilevante,
  calcolaRettificaAnnuale,
  calcolaRettificaCessione,
  fineSorveglianza,
  inizioSorveglianza,
  prospettoRettificheAnno,
  SOGLIA_COSTO_UNITARIO,
  sottoSorveglianza,
  totaleRettificaAnno,
  type BeneSorvegliato,
} from "@/lib/contabilita/rettificaDetrazione";

/**
 * I numeri di questi test vengono dall'art. 59 del Testo unico IVA letto sulla Gazzetta
 * Ufficiale (Suppl. ord. n. 4/L alla GU n. 24 del 30/01/2026), che la rubrica dichiara
 * corrispondente all'art. 19-bis2 DPR 633/72.
 */

function bene(p: Partial<BeneSorvegliato> = {}): BeneSorvegliato {
  return {
    id: "b1",
    descrizione: "Escavatore",
    natura: "ammortizzabile",
    dataAcquisto: "2024-03-10",
    dataEntrataFunzione: "2024-03-10",
    dataUltimazione: null,
    costoUnitario: 80_000,
    impostaAcquisto: 17_600,
    impostaDetratta: 14_080,
    percentualeDetrazioneOrigine: 80,
    coefficienteAmmortamento: 20,
    proRataApplicabile: true,
    opzioneSottoSoglia: false,
    stato: "sorvegliato",
    dataUscita: null,
    ...p,
  };
}

describe("il quinto dei beni ammortizzabili", () => {
  it("rettifica un quinto della differenza sull'imposta dell'acquisto", () => {
    // Imposta 17.600, origine 80%, anno 60%: scostamento 20 punti, oltre soglia.
    // 17.600 × 20% = 3.520; un quinto = 704, a sfavore (detrazione da restituire).
    const r = calcolaRettificaAnnuale(bene(), 2026, 60);
    expect(r?.dovuta).toBe(true);
    expect(r?.anniSorveglianza).toBe(5);
    expect(r?.scostamentoPunti).toBe(20);
    expect(r?.variazioneDetrazione).toBe(-704);
  });

  it("rettifica a favore quando la percentuale dell'anno sale", () => {
    // Origine 60%, anno 85%: 25 punti in più. 17.600 × 25% / 5 = +880 di detrazione.
    const r = calcolaRettificaAnnuale(
      bene({ percentualeDetrazioneOrigine: 60 }),
      2026,
      85,
    );
    expect(r?.variazioneDetrazione).toBe(880);
    expect(r?.dovuta).toBe(true);
  });

  it("la sorveglianza decorre dall'entrata in funzione, non dall'acquisto", () => {
    // Art. 59 c. 2: «nell'anno della loro entrata in funzione ovvero nei quattro anni
    // successivi». Acquistato nel 2024, entrato in funzione nel 2025 → 2025-2029.
    const b = bene({ dataAcquisto: "2024-11-30", dataEntrataFunzione: "2025-02-01" });
    expect(inizioSorveglianza(b)).toBe(2025);
    expect(fineSorveglianza(b)).toBe(2029);
    expect(sottoSorveglianza(b, 2024)).toBe(false);
    expect(sottoSorveglianza(b, 2029)).toBe(true);
  });

  it("senza entrata in funzione la sorveglianza non è iniziata e non si calcola nulla", () => {
    const b = bene({ dataEntrataFunzione: null });
    expect(inizioSorveglianza(b)).toBeNull();
    expect(calcolaRettificaAnnuale(b, 2026, 50)).toBeNull();
  });

  it("acquisto ed entrata in funzione in anni diversi: la prima rettifica è su tutta l'imposta", () => {
    // Art. 59 c. 3, terzo periodo: «la prima rettifica è eseguita, per tutta l'imposta
    // relativa al bene […] anche se lo scostamento non è superiore a dieci punti».
    const b = bene({ dataAcquisto: "2024-11-30", dataEntrataFunzione: "2025-02-01" });
    const r = calcolaRettificaAnnuale(b, 2025, 75);
    expect(r?.tipo).toBe("prima_rettifica_entrata_funzione");
    expect(r?.dovuta).toBe(true);
    // Scostamento di 5 punti: sotto soglia, ma qui la soglia non si applica, e la base è
    // tutta l'imposta: 17.600 × 5% = 880, non un quinto.
    expect(r?.scostamentoPunti).toBe(5);
    expect(r?.variazioneDetrazione).toBe(-880);
    // Negli anni successivi si torna al quinto e alla soglia.
    const definitive = (a: number) => (a === 2025 ? 75 : null);
    expect(calcolaRettificaAnnuale(b, 2026, 75, definitive)?.tipo).toBe("variazione_pro_rata");
    expect(calcolaRettificaAnnuale(b, 2026, 75, definitive)?.dovuta).toBe(false);
  });

  it("dopo la prima rettifica si confronta con l'anno di entrata in funzione, non più con l'acquisto", () => {
    // Acquisto al 100%, in funzione nel 2025 al 60%: il 2025 restituisce tutta la differenza (17.600 × 40%).
    // Nel 2026, ancora al 60%, non c'è niente da restituire: prima usciva un altro quinto, 1.408 €.
    const b = bene({ dataAcquisto: "2024-11-30", dataEntrataFunzione: "2025-02-01", percentualeDetrazioneOrigine: 100 });
    const definitive = (a: number) => (a === 2025 ? 60 : null);
    expect(calcolaRettificaAnnuale(b, 2025, 60, definitive)?.variazioneDetrazione).toBe(-7040);
    expect(calcolaRettificaAnnuale(b, 2026, 60, definitive)).toMatchObject({ dovuta: false, variazioneDetrazione: 0, percentualeOrigine: 60 });
    // Al 30% nel 2027: un quinto di 30 punti, dal 60%.
    expect(calcolaRettificaAnnuale(b, 2027, 30, definitive)?.variazioneDetrazione).toBe(-1056);
  });

  it("se manca il pro-rata definitivo dell'anno di entrata in funzione non inventa un importo", () => {
    const b = bene({ dataAcquisto: "2024-11-30", dataEntrataFunzione: "2025-02-01" });
    const r = calcolaRettificaAnnuale(b, 2026, 40);
    expect(r?.variazioneDetrazione).toBeNull();
    expect(r?.dovuta).toBe(false);
    expect(r?.motivo).toContain("pro-rata definitivo del 2025");
  });
});

describe("la soglia dei dieci punti", () => {
  it("dieci punti esatti non bastano: la norma chiede «superiore a dieci punti»", () => {
    const r = calcolaRettificaAnnuale(bene(), 2026, 70);
    expect(r?.scostamentoPunti).toBe(10);
    expect(r?.dovuta).toBe(false);
    expect(r?.variazioneDetrazione).toBe(0);
    expect(r?.motivo).toContain("entro i dieci punti");
  });

  it("dieci punti e un centesimo bastano", () => {
    const r = calcolaRettificaAnnuale(bene(), 2026, 69.99);
    expect(r?.dovuta).toBe(true);
    expect(r?.variazioneDetrazione).toBeLessThan(0);
  });

  it("sotto soglia non si rettifica, in nessuna delle due direzioni", () => {
    expect(calcolaRettificaAnnuale(bene(), 2026, 75)?.dovuta).toBe(false);
    expect(calcolaRettificaAnnuale(bene(), 2026, 88)?.dovuta).toBe(false);
  });

  it("sotto soglia si rettifica se il contribuente ha esercitato l'opzione quinquennale", () => {
    // Art. 59 c. 3, ultimo periodo: la rettifica «può essere eseguita» anche sotto soglia, a
    // condizione di adottare lo stesso criterio per cinque anni e di comunicarlo.
    const r = calcolaRettificaAnnuale(bene({ opzioneSottoSoglia: true }), 2026, 75);
    expect(r?.dovuta).toBe(true);
    // 17.600 × 5% / 5 = 176.
    expect(r?.variazioneDetrazione).toBe(-176);
    expect(r?.motivo).toContain("opzione quinquennale");
  });

  it("un bene con afferenza specifica non si rettifica per variazione del pro-rata", () => {
    const r = calcolaRettificaAnnuale(bene({ proRataApplicabile: false }), 2026, 40);
    expect(r?.dovuta).toBe(false);
    expect(r?.variazioneDetrazione).toBeNull();
    expect(r?.motivo).toContain("afferenza specifica");
  });
});

describe("il decimo dei fabbricati", () => {
  const fabbricato = bene({
    id: "f1",
    descrizione: "Capannone",
    natura: "fabbricato",
    dataAcquisto: "2024-06-01",
    dataEntrataFunzione: null,
    costoUnitario: 568_181.82,
    impostaAcquisto: 125_000,
    impostaDetratta: 100_000,
    percentualeDetrazioneOrigine: 80,
    coefficienteAmmortamento: 3,
  });

  it("dieci anni, decorrenti dall'acquisto quando non c'è ultimazione", () => {
    expect(anniSorveglianza("fabbricato")).toBe(10);
    expect(inizioSorveglianza(fabbricato)).toBe(2024);
    expect(fineSorveglianza(fabbricato)).toBe(2033);
    expect(sottoSorveglianza(fabbricato, 2033)).toBe(true);
    expect(sottoSorveglianza(fabbricato, 2034)).toBe(false);
  });

  it("l'ultimazione, se c'è, prevale sull'acquisto", () => {
    const b = { ...fabbricato, dataUltimazione: "2026-09-30" };
    expect(inizioSorveglianza(b)).toBe(2026);
    expect(fineSorveglianza(b)).toBe(2035);
  });

  it("rettifica un decimo della differenza, sull'imposta e non sull'imposta detratta", () => {
    // Il caso di accettazione del piano: fabbricato con 100.000 € di IVA detratta all'80%,
    // pro-rata definitivo che scende al 65% nel 2026.
    //
    // La base del decimo è l'IMPOSTA sull'acquisto (125.000 €), perché l'art. 59 c. 3 parla
    // della «differenza tra l'ammontare della detrazione operata e quello corrispondente
    // alla percentuale di detrazione dell'anno di competenza»: 125.000 × 80% − 125.000 × 65%
    // = 18.750, un decimo = 1.875.
    //
    // Il piano si attendeva 1.500, cioè un decimo di 100.000 × 15 punti: quello usa come base
    // l'imposta DETRATTA, non l'imposta. È la differenza segnalata nella relazione.
    const r = calcolaRettificaAnnuale(fabbricato, 2026, 65);
    expect(r?.anniSorveglianza).toBe(10);
    expect(r?.scostamentoPunti).toBe(15);
    expect(r?.variazioneDetrazione).toBe(-1875);
  });

  it("un'area fabbricabile senza ultimazione non produce rettifiche", () => {
    // Art. 59 c. 7: per le aree «l'obbligo di rettifica decennale decorre dalla data di
    // ultimazione dei fabbricati insistenti sulle aree medesime».
    const area = bene({ natura: "area_fabbricabile", dataUltimazione: null });
    expect(inizioSorveglianza(area)).toBeNull();
    expect(calcolaRettificaAnnuale(area, 2026, 50)).toBeNull();
    const ultimata = { ...area, dataUltimazione: "2027-04-01" };
    expect(inizioSorveglianza(ultimata)).toBe(2027);
    expect(fineSorveglianza(ultimata)).toBe(2036);
  });
});

describe("il bene che esce dalla sorveglianza", () => {
  it("finita la sorveglianza non si rettifica più", () => {
    const b = bene({ dataAcquisto: "2018-05-01", dataEntrataFunzione: "2018-05-01" });
    expect(fineSorveglianza(b)).toBe(2022);
    expect(anniResidui(b, 2026)).toBe(0);
    expect(calcolaRettificaAnnuale(b, 2026, 40)).toBeNull();
    // L'ultimo anno utile, invece, si rettifica.
    expect(calcolaRettificaAnnuale(b, 2022, 40)?.dovuta).toBe(true);
  });

  it("gli anni residui comprendono quello in corso", () => {
    const b = bene({ dataAcquisto: "2024-01-01", dataEntrataFunzione: "2024-01-01" });
    expect(anniResidui(b, 2024)).toBe(5);
    expect(anniResidui(b, 2028)).toBe(1);
    expect(anniResidui(b, 2029)).toBe(0);
  });

  it("un bene ceduto resta rilevante per l'anno della cessione, non per quelli dopo", () => {
    const b = bene({ stato: "ceduto", dataUscita: "2026-07-15" });
    expect(sottoSorveglianza(b, 2026)).toBe(true);
    expect(sottoSorveglianza(b, 2027)).toBe(false);
  });

  it("la cessione imponibile rettifica in unica soluzione per gli anni residui", () => {
    // Art. 59 c. 5. Bene 2024-2028, cessione nel 2026: tre anni residui (2026, 2027, 2028).
    // Percentuale al 100%: origine 80 − 100 = −20 punti, a favore.
    // 17.600 × 20% / 5 × 3 = 2.112, sotto il tetto dell'imposta sulla cessione.
    const r = calcolaRettificaCessione(bene(), 2026, true, 9_000);
    expect(r?.anniResidui).toBe(3);
    expect(r?.variazioneDetrazione).toBe(2112);
  });

  it("la rettifica da cessione non supera l'imposta sulla cessione", () => {
    const r = calcolaRettificaCessione(bene(), 2026, true, 1_500);
    expect(r?.variazioneDetrazione).toBe(1500);
    expect(r?.motivo).toContain("Limitata all'imposta sulla cessione");
  });

  it("senza imposta sulla cessione il tetto non si applica, e lo dice", () => {
    const r = calcolaRettificaCessione(bene(), 2026, true, null);
    expect(r?.variazioneDetrazione).toBe(2112);
    expect(r?.motivo).toContain("il tetto di legge non è stato applicato");
  });
});

describe("la soglia dei beni rilevanti", () => {
  it("un bene di costo unitario non superiore a 516,46 € non entra in sorveglianza", () => {
    expect(beneRilevante("ammortizzabile", 400, 20).rilevante).toBe(false);
    expect(beneRilevante("ammortizzabile", SOGLIA_COSTO_UNITARIO, 20).rilevante).toBe(false);
    expect(beneRilevante("ammortizzabile", 516.47, 20).rilevante).toBe(true);
  });

  it("un coefficiente di ammortamento superiore al 25% esclude il bene", () => {
    expect(beneRilevante("ammortizzabile", 10_000, 25).rilevante).toBe(true);
    expect(beneRilevante("ammortizzabile", 10_000, 25.01).rilevante).toBe(false);
  });

  it("i fabbricati sono sempre sorvegliati, qualunque sia il coefficiente", () => {
    expect(beneRilevante("fabbricato", 100, 90).rilevante).toBe(true);
  });
});

describe("il prospetto dell'anno", () => {
  it("somma solo le rettifiche dovute e tiene fuori i beni già usciti", () => {
    const beni = [
      bene({ id: "a" }), // 2024-2028, −704
      bene({ id: "b", percentualeDetrazioneOrigine: 60 }), // sotto soglia a 60 → 0
      bene({ id: "c", dataAcquisto: "2015-01-01", dataEntrataFunzione: "2015-01-01" }), // fuori
    ];
    const p = prospettoRettificheAnno(beni, 2026, 60);
    expect(p.righe.map((r) => r.beneId)).toEqual(["a", "b"]);
    expect(p.totale).toBe(-704);
    expect(totaleRettificaAnno(beni, 2026, 60)).toBe(-704);
  });

  it("nell'anno della vendita conta la rettifica in unica soluzione, non la quota annua", () => {
    const venduto = bene({ stato: "ceduto", dataUscita: "2026-07-15", cessioneImponibile: true, impostaCessione: 9_000 });
    const p = prospettoRettificheAnno([venduto], 2026, 60);
    // La quota annua sarebbe −704; la vendita con IVA vale +2.112 per i tre anni che restano.
    expect(p.righe[0]).toMatchObject({ tipo: "cessione", variazioneDetrazione: 2112, dovuta: true });
    expect(p.totale).toBe(2112);
    expect(prospettoRettificheAnno([venduto], 2027, 60).righe).toEqual([]);
  });

  it("una vendita di cui non si sa se è con IVA resta senza importo, e lo dice", () => {
    const p = prospettoRettificheAnno([bene({ stato: "ceduto", dataUscita: "2026-07-15" })], 2026, 60);
    expect(p.righe[0].variazioneDetrazione).toBeNull();
    expect(p.righe[0].motivo).toContain("indica se la vendita è soggetta a IVA");
    expect(p).toMatchObject({ totale: 0, nonCalcolabili: 1 });
  });

  it("senza percentuale dell'anno elenca i beni e non calcola, senza inventare zero", () => {
    const p = prospettoRettificheAnno([bene()], 2026, null);
    expect(p.righe).toHaveLength(1);
    expect(p.righe[0].variazioneDetrazione).toBeNull();
    expect(p.nonCalcolabili).toBe(1);
    expect(p.totale).toBe(0);
  });
});
