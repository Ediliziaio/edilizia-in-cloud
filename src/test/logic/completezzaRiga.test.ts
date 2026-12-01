/**
 * La riga leggibile dell'indice di completezza, e i mesi che la banca non copre.
 *
 * Due cose si provano qui, perché sono le due che decidono se qualcuno se ne
 * accorge alle sei del mattino:
 *  · quale voce vince (la cosa peggiore), e come si scrive l'andamento;
 *  · che un controllo cieco lo dica, e che senza permesso non dica «coperto».
 *
 * I numeri sono quelli veri di Impresa Vulcano del 01/12/2026.
 */
import { describe, expect, it } from "vitest";
import {
  andamento, mesiScopertiTesto, perPeggioramento, rigaCompletezza, righeCompletezza,
  totaleTesto, vocePeggiore, type AziendaCompletezza,
} from "../../../supabase/functions/_shared/completezzaTesti.ts";
import {
  coperturaDaDire, mesiScoperti, periodiScoperti, puoCaricareSubito, senzaContoCollegato,
  type CoperturaBanca,
} from "@/lib/finance/coperturaBanca";

const voce = (quante: number, importo = 0) => ({ quante, importo });

/** Impresa Vulcano, misura del 01/12/2026. */
function vulcano(oltre: Partial<AziendaCompletezza> = {}): AziendaCompletezza {
  return {
    company_id: "7c87c209-7868-42d0-ad98-6c95ac6de196",
    azienda: "Impresa Vulcano S.r.l.",
    giorno: "2026-12-01",
    aperti: 306,
    euro: 1_420_880.98,
    mesi_scoperti: 7,
    voci: {
      uscite_banca_senza_documento: voce(109, 687_367.06),
      distinte_non_abbinate: voce(4, 383_150.03),
      rid_non_abbinati: voce(19, 11_052.45),
      distinte_con_scarto: { quante: 7, scarto_massimo: 8_866.46 },
      fatture_non_registrate: voce(37, 120_439.52),
      note_credito_scollegate: voce(33, 71_581.10),
      rate_senza_data: voce(97, 147_290.82),
      mesi_senza_copertura: {
        quante: 7,
        periodi: [{ dal: "2026-01-01", al: "2026-08-18", mesi: 7 }],
      },
    },
    copertura: {
      permesso: true, conti: 5, conti_manuali: 0, primo_movimento: "2026-08-19",
      periodi: [{ dal: "2026-01-01", al: "2026-08-18", mesi: 7 }],
    },
    ieri: null,
    ...oltre,
  };
}

describe("La cosa peggiore: vince chi pesa di più in euro", () => {
  it("su Vulcano sono le uscite di banca senza documento, non le 97 rate senza scadenza", () => {
    const p = vocePeggiore(vulcano());
    expect(p?.chiave).toBe("uscite_banca_senza_documento");
    expect(p?.testo).toBe("109 uscite in banca senza documento per 687.367,06 €");
  });

  it("le distinte fuori soglia si dicono come scarto, non come somma", () => {
    const solo = vulcano({
      voci: { distinte_con_scarto: { quante: 7, scarto_massimo: 8_866.46 } },
    });
    expect(vocePeggiore(solo)?.testo).toBe("7 addebiti che non quadrano con la banca — fino a 8.866,46 € di scarto");
  });

  it("senza nessun importo vince chi ha più pezzi", () => {
    const a = vulcano({ voci: { rate_senza_data: voce(12, 0), note_credito_scollegate: voce(3, 0) } });
    expect(vocePeggiore(a)?.chiave).toBe("rate_senza_data");
  });

  it("a pari peso e pari pezzi vince la voce più grave: i soldi usciti dal conto", () => {
    const a = vulcano({ voci: { rate_senza_data: voce(2, 100), uscite_banca_senza_documento: voce(2, 100) } });
    expect(vocePeggiore(a)?.chiave).toBe("uscite_banca_senza_documento");
  });

  it("le voci a zero non partecipano, e i mesi scoperti mai", () => {
    const a = vulcano({
      voci: {
        uscite_banca_senza_documento: voce(0, 0),
        mesi_senza_copertura: { quante: 7, periodi: [{ dal: "2026-01-01", al: "2026-08-18", mesi: 7 }] },
        note_credito_scollegate: voce(33, 71_581.10),
      },
    });
    expect(vocePeggiore(a)?.chiave).toBe("note_credito_scollegate");
  });
});

describe("L'andamento: un buco fermo e un buco che cresce si dicono diversi", () => {
  it("senza la misura di prima non si dice «come ieri»: sarebbe una bugia rassicurante", () => {
    expect(andamento(vulcano({ ieri: null }))).toBe("prima misura: da domani si vede se cresce");
  });

  it("uguale a ieri = arretrato, non guasto", () => {
    const a = vulcano({
      ieri: { giorno: "2026-11-30", aperti: 306, euro: 1_420_880.98, mesi_scoperti: 7, voci: {} },
    });
    expect(andamento(a)).toBe("fermo da ieri: è arretrato da smaltire, non un guasto");
  });

  it("in crescita lo dice, col segno e con quanto", () => {
    const a = vulcano({
      ieri: { giorno: "2026-11-30", aperti: 303, euro: 1_412_664.24, mesi_scoperti: 7, voci: {} },
    });
    expect(andamento(a)).toBe("+3 cose e +8.216,74 € da ieri — sta crescendo");
  });

  it("in calo non dice «sta crescendo»", () => {
    const a = vulcano({
      ieri: { giorno: "2026-11-30", aperti: 310, euro: 1_430_880.98, mesi_scoperti: 7, voci: {} },
    });
    expect(andamento(a)).toBe("-4 cose e -10.000,00 € da ieri");
  });

  it("un mese scoperto in più è un peggioramento anche a documenti fermi", () => {
    const a = vulcano({
      mesi_scoperti: 8,
      ieri: { giorno: "2026-11-30", aperti: 306, euro: 1_420_880.98, mesi_scoperti: 7, voci: {} },
    });
    expect(andamento(a)).toBe("+1 mese scoperto da ieri — sta crescendo");
  });

  it("se il controllo non ha girato ieri si cita la data, non si chiama «ieri» una misura vecchia", () => {
    const a = vulcano({
      ieri: { giorno: "2026-11-27", aperti: 300, euro: 1_420_880.98, mesi_scoperti: 7, voci: {} },
    });
    expect(andamento(a)).toBe("+6 cose dal 27/11/2026 — sta crescendo");
  });
});

describe("La riga del rapporto del mattino", () => {
  it("dice la cosa peggiore, l'andamento, il totale e il periodo che la banca non copre", () => {
    const riga = rigaCompletezza(vulcano({
      ieri: { giorno: "2026-11-30", aperti: 303, euro: 1_412_664.24, mesi_scoperti: 7, voci: {} },
    }));
    expect(riga).toEqual({
      azienda: "Impresa Vulcano S.r.l.",
      "la cosa peggiore": "109 uscite in banca senza documento per 687.367,06 €",
      andamento: "+3 cose e +8.216,74 € da ieri — sta crescendo",
      "in tutto": "306 cose aperte, 1.420.880,98 € da spiegare",
      "la banca non copre": "dal 01/01/2026 al 18/08/2026: il confronto con la banca non copre quel periodo (7 mesi)",
    });
  });

  it("senza conto collegato lo dice con altre parole: il confronto non esiste", () => {
    const senzaBanca = [{ dal: "2026-01-01", al: "2026-11-30", mesi: 11 }];
    const a = vulcano({
      mesi_scoperti: 11,
      voci: { mesi_senza_copertura: { quante: 11, periodi: senzaBanca } },
      copertura: { permesso: true, conti: 0, conti_manuali: 0, periodi: senzaBanca },
    });
    expect(mesiScopertiTesto(a)).toBe("nessun conto bancario collegato: dal 01/01/2026 al 30/11/2026 il confronto con la banca non esiste");
  });

  it("la banca che copre tutto non aggiunge nessuna riga", () => {
    const riga = rigaCompletezza(vulcano({ mesi_scoperti: 0 }));
    expect(riga["la banca non copre"]).toBeUndefined();
  });

  it("niente documenti aperti ma mesi scoperti: la riga c'è e lo dice", () => {
    const a = vulcano({ aperti: 0, euro: 0, voci: {} });
    expect(totaleTesto(a)).toBe("niente di aperto nei documenti");
    expect(rigaCompletezza(a)["la cosa peggiore"]).toBe("nessun documento aperto");
    expect(rigaCompletezza(a)["la banca non copre"]).toBeTruthy();
  });

  it("gli avvisi spenti si dicono: altrimenti il numero sembra sorvegliato e non lo è", () => {
    expect(rigaCompletezza(vulcano({ avvisi_spenti: true }))["nota"]).toContain("avvisi della quadratura sono spenti");
  });

  it("chi peggiora viene prima di chi ha di più ma è fermo", () => {
    const cresce = vulcano({
      company_id: "a", azienda: "Piccola che cresce", aperti: 20, euro: 50_000,
      ieri: { giorno: "2026-11-30", aperti: 10, euro: 10_000, mesi_scoperti: 0, voci: {} },
    });
    const ferma = vulcano({
      company_id: "b", azienda: "Grande ferma",
      ieri: { giorno: "2026-11-30", aperti: 306, euro: 1_420_880.98, mesi_scoperti: 7, voci: {} },
    });
    expect(perPeggioramento([ferma, cresce]).map((a) => a.azienda)).toEqual(["Piccola che cresce", "Grande ferma"]);
    expect(righeCompletezza([ferma, cresce])[0]["azienda"]).toBe("Piccola che cresce");
  });
});

describe("I mesi che la banca non copre", () => {
  const vulcanoCopertura: CoperturaBanca = {
    permesso: true, dal: "2026-01-01", al: "2026-11-30", mesi: 11, mesi_scoperti: 7,
    movimenti: 519, primo_movimento: "2026-08-19", ultimo_movimento: "2026-12-01",
    conti: 5, conti_manuali: 0,
    periodi: [{ dal: "2026-01-01", al: "2026-08-18", mesi: 7 }],
  };

  it("su Vulcano è un periodo solo, dal 1° gennaio al 18 agosto", () => {
    expect(coperturaDaDire(vulcanoCopertura)).toBe(true);
    expect(mesiScoperti(vulcanoCopertura)).toBe(7);
    expect(periodiScoperti(vulcanoCopertura)).toEqual([{ dal: "2026-01-01", al: "2026-08-18", mesi: 7 }]);
  });

  it("l'estremo destro è il giorno PRIMA del primo movimento, non la fine del mese", () => {
    const [p] = periodiScoperti(vulcanoCopertura);
    expect(p.al).toBe("2026-08-18");
    expect(vulcanoCopertura.primo_movimento).toBe("2026-08-19");
  });

  it("senza permesso NON si dice «coperto»: non si dice niente", () => {
    const cieco: CoperturaBanca = { permesso: false };
    expect(coperturaDaDire(cieco)).toBe(false);
    expect(mesiScoperti(cieco)).toBe(0);
    expect(periodiScoperti(cieco)).toEqual([]);
    // E non si offre di caricare niente: non si sa se serve.
    expect(senzaContoCollegato(cieco)).toBe(false);
  });

  it("banca che copre tutto: niente da dire", () => {
    const piena: CoperturaBanca = { permesso: true, mesi_scoperti: 0, periodi: [], conti: 3, conti_manuali: 1 };
    expect(coperturaDaDire(piena)).toBe(false);
    expect(periodiScoperti(piena)).toEqual([]);
  });

  it("i periodi escono in ordine, dal più vecchio, e quelli vuoti si scartano", () => {
    const a_buchi: CoperturaBanca = {
      permesso: true, mesi_scoperti: 3, conti: 2, conti_manuali: 0,
      periodi: [
        { dal: "2026-10-01", al: "2026-11-30", mesi: 2 },
        { dal: "2026-03-01", al: "2026-03-14", mesi: 1 },
        { dal: "2026-05-01", al: "2026-05-31", mesi: 0 },
      ],
    };
    expect(periodiScoperti(a_buchi).map((p) => p.dal)).toEqual(["2026-03-01", "2026-10-01"]);
  });

  it("nessun conto collegato è un'altra cosa da un periodo mancante", () => {
    expect(senzaContoCollegato({ permesso: true, mesi_scoperti: 11, conti: 0 })).toBe(true);
    expect(senzaContoCollegato(vulcanoCopertura)).toBe(false);
  });

  it("l'estratto conto si carica solo dove c'è un conto creato a mano", () => {
    // Su Vulcano i conti sono Open Banking: i movimenti li scrive il
    // collegamento, e due fonti sullo stesso conto sarebbero righe doppie.
    expect(puoCaricareSubito(vulcanoCopertura.conti_manuali)).toBe(false);
    expect(puoCaricareSubito(2)).toBe(true);
  });
});
