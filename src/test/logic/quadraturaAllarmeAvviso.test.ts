import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * L'avviso «lo scadenzario non torna con la banca» (30/11/2026).
 *
 * Il 31/08 la banca aveva ritirato 49.287,74 € di Ri.Ba. e nello scadenzario di
 * Impresa Vulcano ne risultavano 24.616: l'ha scoperto il titolare da solo, tre
 * mesi dopo, guardando l'estratto conto. Qui si tiene fermo che l'oggetto si
 * capisca senza aprire l'email, che la riga più grossa non finisca sotto a
 * dodici righe da duemila euro, che Ri.Ba. e RID si distinguano, e che la
 * soglia e la cadenza restino nel database.
 */
import {
  componiAvvisoQuadratura,
  componiRipristinoQuadratura,
  contorno,
  causaleBreve,
  etichettaAddebito,
  euro,
  percento,
  giorno,
  perGravita,
  quantiAddebiti,
  vociAvviso,
  RIGHE_PER_AZIENDA,
  rigaDistinta,
  righeMattino,
  type AziendaCheNonQuadra,
  type DistintaFuoriSoglia,
} from "../../../supabase/functions/_shared/quadraturaAllarmeTesti.ts";

const addebito = (
  data: string, strumento: "riba" | "rid", banca: number, nostre: number, riba = 3,
): DistintaFuoriSoglia => ({
  data, strumento, banca, nostre, riba,
  scarto: Math.round((nostre - banca) * 100) / 100,
  scarto_pct: Math.round((nostre - banca) / banca * 1000) / 10,
});

const vulcano = (elenco: DistintaFuoriSoglia[]): AziendaCheNonQuadra => ({
  company_id: "7c87c209-7868-42d0-ad98-6c95ac6de196",
  azienda: "Impresa Vulcano S.r.l.",
  distinte: elenco.length,
  distinte_riba: elenco.filter((d) => d.strumento !== "rid").length,
  distinte_rid: elenco.filter((d) => d.strumento === "rid").length,
  scarto_massimo: Math.max(...elenco.map((d) => Math.abs(Number(d.scarto ?? 0)))),
  banca: elenco.reduce((t, d) => t + Number(d.banca ?? 0), 0),
  nostre: elenco.reduce((t, d) => t + Number(d.nostre ?? 0), 0),
  dalla: elenco.map((d) => d.data).sort()[0] ?? null,
  elenco,
  soglia_pct: 1,
  soglia_euro: 500,
  impronta: "x",
  altro: {
    fatture_non_registrate: { quante: 40, importo: 123340.62 },
    rate_senza_data: { quante: 98, importo: 147424.82 },
    distinte_con_scarto: { quante: 4, scarto_massimo: 19087.4 },
  },
});

const grossa: DistintaFuoriSoglia = {
  ...addebito("2026-08-31", "riba", 49287.74, 30200.34, 15),
  causale: "RITIRO DISPOSIZIONE ELETTRONICA RIBA RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0015 DEL 31/08/26",
};
const ridPiccoli = [
  addebito("2026-08-20", "rid", 1193.5, 3148.48),
  addebito("2026-08-24", "rid", 1079.17, 4594.85),
  addebito("2026-09-01", "rid", 771.78, 2731.8),
  addebito("2026-10-05", "rid", 76.25, 4601.66),
  addebito("2026-10-20", "rid", 1161.67, 6786.28),
];

const valore = (dettagli: Array<[string, string]>, etichetta: string) =>
  dettagli.find(([e]) => e === etichetta)?.[1];

describe("i numeri e le date, come li legge un commercialista", () => {
  it("gli importi in euro con due decimali e il punto delle migliaia", () => {
    expect(euro(19087.4)).toBe("19.087,40 €");
    // In italiano i numeri di quattro cifre non si raggrupperebbero: in una
    // colonna di importi «1223,22» si legge come diecimila al volo.
    expect(euro(1223.22)).toBe("1.223,22 €");
    expect(euro(null)).toBe("0,00 €");
  });

  it("le percentuali col segno e la virgola", () => {
    expect(percento(725.2)).toBe("+725,2%");
    expect(percento(-38.7)).toBe("-38,7%");
  });

  it("le date in italiano, e il «senza data» detto a parole", () => {
    expect(giorno("2026-08-31")).toBe("31/08/2026");
    expect(giorno(null)).toBe("senza data");
  });
});

describe("la causale della banca si cita, non si interpreta", () => {
  it("toglie la frase ripetuta due volte", () => {
    expect(causaleBreve("RITIRO DISPOSIZIONE ELETTRONICA RIBA RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0015 DEL 31/08/26"))
      .toBe("RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0015 DEL 31/08/26");
  });

  it("toglie la coda dei numeri di contratto e del mandato", () => {
    // Le tre Mercedes differiscono solo nel numero di contratto: tagliata la
    // coda, la citazione è la stessa e il gruppo può mostrarla.
    const a = causaleBreve("ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p. N: 1171090510/18 ID:740714391471244-0005 DEB: IMPRESA VULCANO S.R.L.");
    const b = causaleBreve("ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p. N: 1196503678/67 ID:740714391471244-0005 DEB: IMPRESA VULCANO S.R.L.");
    expect(a).toBe("ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p.");
    expect(b).toBe(a);
  });

  it("senza causale non inventa niente", () => {
    expect(causaleBreve(null)).toBeNull();
    expect(causaleBreve("")).toBeNull();
  });
});

describe("Ri.Ba. e RID non si confondono", () => {
  it("l'etichetta dice quale strumento è", () => {
    expect(etichettaAddebito(grossa)).toBe("distinta Ri.Ba. del 31/08/2026");
    expect(etichettaAddebito(ridPiccoli[0])).toBe("addebiti RID del 20/08/2026");
  });

  it("la riga mette la banca e noi uno accanto all'altro, con lo scarto", () => {
    expect(rigaDistinta(grossa)).toBe(
      "la banca ha ritirato 49.287,74 €, a noi risultano 30.200,34 € su 15 Ri.Ba. — scarto -19.087,40 €" +
        " (-38,7%) — in banca: «RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0015 DEL 31/08/26»",
    );
  });

  it("un addebito senza nessuna rata si dice così, non con un -100%", () => {
    // Su Vulcano sono i tre leasing Mercedes da 1.593,87 €: la banca li addebita
    // e in piattaforma non esiste la rata. È un costo che manca, non uno scarto.
    const senzaRata: DistintaFuoriSoglia = {
      data: "2026-08-31", strumento: "rid", banca: 1593.87, nostre: 0, riba: 0,
      scarto: -1593.87, scarto_pct: -100,
    };
    expect(rigaDistinta(senzaRata)).toBe(
      "la banca ha addebitato 1.593,87 € e in piattaforma non c'è nessuna rata RID: è un costo che manca",
    );
    // Con la causale, la riga che il titolare ha davanti sull'estratto conto.
    expect(rigaDistinta({ ...senzaRata, causale: "ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p. N: 1171090510/18" }))
      .toContain("in banca: «ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p.»");
  });

  it("il conteggio li separa: tre Ri.Ba. e dodici RID non sono quindici Ri.Ba.", () => {
    const a = vulcano([grossa, ...ridPiccoli]);
    expect(quantiAddebiti(a)).toBe("6 addebiti (1 distinta Ri.Ba. e 5 RID)");
  });
});

describe("l'avviso da spedire", () => {
  it("dall'oggetto si capisce chi è e di quanto, senza aprire l'email", () => {
    const { oggetto } = componiAvvisoQuadratura([vulcano([grossa])], { motivo: "primo" });
    expect(oggetto).toBe(
      "URGENTE — Impresa Vulcano S.r.l.: lo scadenzario non torna con la banca per 19.087,40 €",
    );
  });

  it("più aziende: quante sono e lo scarto peggiore", () => {
    const altra: AziendaCheNonQuadra = { ...vulcano([ridPiccoli[0]]), azienda: "Renova S.r.l." };
    const { oggetto } = componiAvvisoQuadratura([vulcano([grossa]), altra], { motivo: "primo" });
    expect(oggetto).toBe("URGENTE — 2 aziende: lo scadenzario non torna con la banca, fino a 19.087,40 €");
  });

  it("la riga più grossa viene prima, non la più vecchia", () => {
    // Per data il primo sarebbe un RID da 1.954 €: lo scarto Ri.Ba. da 19.087
    // finirebbe in fondo, dove non lo legge nessuno.
    const { dettagli } = componiAvvisoQuadratura([vulcano([...ridPiccoli, grossa])]);
    expect(dettagli[0][0]).toBe("Impresa Vulcano S.r.l. — distinta Ri.Ba. del 31/08/2026");
    expect(perGravita([...ridPiccoli, grossa])[0]).toBe(grossa);
  });

  it("per azienda stanno quattro righe, le altre si contano", () => {
    const { dettagli } = componiAvvisoQuadratura([vulcano([...ridPiccoli, grossa])]);
    const righe = dettagli.filter(([e]) => e.includes("del "));
    expect(righe).toHaveLength(RIGHE_PER_AZIENDA);
    expect(valore(dettagli, "Impresa Vulcano S.r.l. — e altro"))
      .toBe("altri 2 addebiti oltre soglia, più piccoli");
  });

  it("gli addebiti uguali senza rata sono un problema solo, non tre", () => {
    // Su Vulcano sono i tre canoni Mercedes da 1.593,87 € (31/08, 30/09, 30/11):
    // la banca li paga e in piattaforma non c'è nessuna rata. Come tre righe
    // uguali occupavano tre dei quattro posti dell'email.
    const mercedes = ["2026-08-31", "2026-09-30", "2026-11-30"].map((data, i): DistintaFuoriSoglia => ({
      data, strumento: "rid", banca: 1593.87, nostre: 0, riba: 0, scarto: -1593.87, scarto_pct: -100,
      causale: `ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p. N: 117109051${i}/18 ID:7407143914`,
    }));
    const voci = vociAvviso(vulcano([grossa, ...mercedes]));
    expect(voci).toHaveLength(2);
    expect(voci[1].etichetta).toBe("addebiti RID da 1.593,87 €, sempre uguali");
    expect(voci[1].testo).toContain("3 volte (31/08/2026, 30/09/2026, 30/11/2026): 4.781,61 €");
    expect(voci[1].testo).toContain("un fornitore le cui fatture non entrano");
    // La citazione c'è perché, tolta la coda, le tre causali sono la stessa.
    expect(voci[1].testo).toContain("in banca: «ADDEBITO SDD FINANZIAMENTI MercedesBenzFiSerIT S.p.»");
    // Il gruppo pesa il totale, ma 19.087 € restano sopra 4.781 €.
    expect(voci[0].peso).toBeGreaterThan(voci[1].peso);
  });

  it("gli altri numeri dello scadenzario fanno da contorno, non da titolo", () => {
    const { dettagli } = componiAvvisoQuadratura([vulcano([grossa])]);
    expect(valore(dettagli, "Impresa Vulcano S.r.l. — nello scadenzario"))
      .toBe("40 fatture ricevute da registrare (123.340,62 €) · 98 rate senza scadenza (147.424,82 €)");
  });

  it("dice dove si guarda e che la soglia si può tarare", () => {
    const { dettagli } = componiAvvisoQuadratura([vulcano([grossa])]);
    const cosaFare = valore(dettagli, "Cosa fare") ?? "";
    expect(cosaFare).toContain("Confronto con la banca");
    expect(cosaFare).toContain("si avvisa oltre 1% E oltre 500,00 € sullo stesso addebito");
  });

  it("una distinta nuova lo dice, il promemoria dice che numero è", () => {
    const nuova = componiAvvisoQuadratura([vulcano([grossa])], { motivo: "nuova" });
    expect(valore(nuova.dettagli, "Cos'è cambiato")).toContain("adesso non torna");
    const promemoria = componiAvvisoQuadratura([vulcano([grossa])], { motivo: "promemoria", avvisoNumero: 3 });
    expect(valore(promemoria.dettagli, "Promemoria")).toBe("3° avviso: non è ancora sistemato");
    // Il primo avviso non è un promemoria: niente riga.
    const primo = componiAvvisoQuadratura([vulcano([grossa])], { motivo: "primo", avvisoNumero: 1 });
    expect(valore(primo.dettagli, "Promemoria")).toBeUndefined();
  });

  it("quando torna a posto si dice: il silenzio non prova niente", () => {
    const { oggetto, dettagli } = componiRipristinoQuadratura({
      azione: "risolto", ore_aperto: 26, avvisi_mandati: 2, aziende_prima: [vulcano([grossa])],
    });
    expect(oggetto).toBe("Risolto — lo scadenzario torna con la banca");
    expect(valore(dettagli, "Erano")).toBe("Impresa Vulcano S.r.l.");
    expect(valore(dettagli, "Avvisi mandati")).toBe("2");
  });
});

describe("la riga del rapporto del mattino", () => {
  it("una riga per azienda: cosa non torna, di quanto, su quale addebito", () => {
    const [riga] = righeMattino([vulcano([...ridPiccoli, grossa])]);
    expect(riga.azienda).toBe("Impresa Vulcano S.r.l.");
    expect(riga["non torna per"]).toBe("19.087,40 € sulla distinta Ri.Ba. del 31/08/2026");
    expect(riga["fuori soglia"]).toBe("6 addebiti (1 distinta Ri.Ba. e 5 RID) dal 20/08/2026");
    expect(riga["banca contro noi"]).toContain(" contro ");
  });

  it("le voci a zero non si scrivono", () => {
    expect(contorno({ fatture_non_registrate: { quante: 0, importo: 0 } })).toBe("");
    expect(contorno(null)).toBe("");
  });
});

describe("la soglia e la cadenza stanno nel database, non nel codice", () => {
  const sorgente = (f: string) =>
    readFileSync(join(process.cwd(), "supabase/functions", f), "utf8");

  it("il controllo non scrive le ore del promemoria: le chiede al database", () => {
    const codice = sorgente("ops-canarino/quadratura.ts");
    // Passa null: la cadenza la decide platform_settings.quadratura_promemoria_ore.
    expect(codice).toContain("p_ore_promemoria: opzioni.orePromemoria ?? null");
    // Nessuna soglia numerica cablata nel controllo.
    expect(codice).not.toMatch(/const\s+(SOGLIA|ORE|PCT|EURO)\s*=/);
  });

  it("la migrazione tiene le soglie in platform_settings e nelle impostazioni dell'azienda", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20290708400000_quadratura_soglie_tarabili.sql"),
      "utf8",
    );
    expect(sql).toContain("quadratura_scarto_pct_minimo");
    expect(sql).toContain("quadratura_scarto_euro_minimo");
    expect(sql).toContain("quadratura_promemoria_ore");
    expect(sql).toContain("quadratura_avvisi boolean NOT NULL DEFAULT true");
    // Su questa tabella authenticated ha il GRANT per colonna: una colonna
    // nuova che il browser legge va aggiunta, o la select fallisce per tutti.
    expect(sql).toMatch(/GRANT SELECT \(quadratura_avvisi, quadratura_scarto_pct, quadratura_scarto_euro\)/);
  });

  it("un allarme aperto per volta, con l'impronta per riconoscere una distinta nuova", () => {
    const sql = readFileSync(
      join(process.cwd(), "supabase/migrations/20290708500000_quadratura_allarme_aziende.sql"),
      "utf8",
    );
    expect(sql).toContain("ops_quadratura_allarme_uno_aperto");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain("'nuova'");
  });
});
