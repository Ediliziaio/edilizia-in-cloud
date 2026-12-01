/**
 * La coda delle uscite senza documento: le proposte e i ricorrenti (01/12/2026).
 *
 * I casi sono quelli veri di Impresa Vulcano, con i nomi dei fornitori cambiati:
 * il bonifico che combacia con una fattura sola, quello che ne trova due, la
 * fattura pagata in più rate, la distinta Ri.Ba. che non si chiude contro un
 * documento, l'F24 che una fattura non l'avrà mai, e i tre addebiti di leasing
 * identici che si chiudono insieme.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  candidatiPerImporto,
  candidatiProposti,
  esitoProposta,
  etichettaCausale,
  gruppiRicorrenti,
  propostaUnica,
  puoChiedereLaFattura,
  riepilogoCoda,
  righeDaAbbinare,
  senzaFornitore,
  vaAlBancoDistinte,
  type CandidatoUscita,
  type NaturaUscita,
  type SommaRate,
  type UscitaSenzaDocumento,
} from "@/lib/finance/usciteSenzaDocumento";

let contatore = 0;

function candidato(p: Partial<CandidatoUscita> & { residuo: number }): CandidatoUscita {
  contatore += 1;
  return {
    tipo: "rata_fornitore",
    id: `doc-${contatore}`,
    titolo: `Rata ${contatore}`,
    sottotitolo: null,
    fattura_id: null,
    origine: "fornitore",
    ...p,
  };
}

function uscita(p: Partial<UscitaSenzaDocumento> & { importo: number }): UscitaSenzaDocumento {
  contatore += 1;
  return {
    id: `mov-${contatore}`,
    data: "2026-11-10",
    causale: "Bonifico tramite Internet Banking *ESEMPIO LEGNAMI SRL SALDO FATTURA",
    categoria: null,
    conto: null,
    natura: "bonifico" as NaturaUscita,
    fornitore_id: "forn-1",
    fornitore: "ESEMPIO LEGNAMI S.R.L.",
    gruppo: `gruppo-${contatore}`,
    gruppo_quanti: 1,
    candidati: [],
    somme_rate: [],
    ...p,
  };
}

describe("le proposte", () => {
  it("un candidato del fornitore con l'importo esatto si chiude in un clic", () => {
    const r = uscita({ importo: 17325, candidati: [candidato({ residuo: 17325 })] });
    expect(esitoProposta(r)).toBe("chiudibile");
    expect(propostaUnica(r)?.residuo).toBe(17325);
  });

  it("due candidati con lo stesso importo li sceglie una persona", () => {
    const r = uscita({
      importo: 5000,
      candidati: [candidato({ residuo: 5000 }), candidato({ residuo: 5000 })],
    });
    expect(esitoProposta(r)).toBe("piu_candidati");
    expect(propostaUnica(r)).toBeNull();
  });

  it("un candidato che non torna al centesimo non è una proposta", () => {
    // 5.850 contro 5.670: i 180 € dell'esempio HABITAT. Non si assorbono.
    const r = uscita({ importo: 5670, candidati: [candidato({ residuo: 5850 })] });
    expect(esitoProposta(r)).toBe("senza_documento");
    expect(propostaUnica(r)).toBeNull();
  });

  it("un centesimo di differenza basta a non chiudere", () => {
    const r = uscita({ importo: 307.44, candidati: [candidato({ residuo: 307.45 })] });
    expect(esitoProposta(r)).toBe("senza_documento");
  });

  it("l'importo esatto in virgola mobile non sbaglia (0,1 + 0,2)", () => {
    const r = uscita({ importo: 0.3, candidati: [candidato({ residuo: 0.1 + 0.2 })] });
    expect(esitoProposta(r)).toBe("chiudibile");
  });

  it("un candidato trovato col solo importo si mostra ma non è una proposta", () => {
    // 102,29 € pagati al distributore combaciano con una fattura qualunque:
    // è una coincidenza, e contarla sarebbe peggio del silenzio.
    const r = uscita({
      importo: 102.29,
      fornitore_id: null,
      fornitore: null,
      natura: "carta",
      causale: "PAGAMENTO SU CIRCUITO INTERNAZIONALE TAMOIL 4047 MAGNAGO ITA",
      candidati: [candidato({ residuo: 102.29, origine: "importo", tipo: "ricevuta" })],
    });
    expect(esitoProposta(r)).toBe("senza_documento");
    expect(candidatiProposti(r)).toHaveLength(0);
    expect(candidatiPerImporto(r)).toHaveLength(1);
    expect(senzaFornitore(r)).toBe(true);
  });

  it("nessun candidato: il movimento è l'unica traccia del pagamento", () => {
    const r = uscita({ importo: 8920, candidati: [] });
    expect(esitoProposta(r)).toBe("senza_documento");
    expect(puoChiedereLaFattura(r)).toBe(true);
  });

  it("l'importo come somma delle rate di una fattura", () => {
    // CAME: 43.871,20 in tre da 14.623,73 (l'ultima col centesimo di resto).
    const somma: SommaRate = {
      fattura_id: "fatt-1",
      totale: 43871.2,
      quante: 3,
      rate: [
        { id: "r1", numero: 1, residuo: 14623.73 },
        { id: "r2", numero: 2, residuo: 14623.73 },
        { id: "r3", numero: 3, residuo: 14623.74 },
      ],
    };
    const r = uscita({ importo: 43871.2, somme_rate: [somma] });
    expect(esitoProposta(r)).toBe("somma_rate");
    expect(righeDaAbbinare(r, somma)).toEqual([
      { tipo: "rata_fornitore", id: "r1", importo: 14623.73 },
      { tipo: "rata_fornitore", id: "r2", importo: 14623.73 },
      { tipo: "rata_fornitore", id: "r3", importo: 14623.74 },
    ]);
  });

  it("una somma di rate che non torna non vale", () => {
    const r = uscita({
      importo: 43871.2,
      somme_rate: [{ fattura_id: "f", totale: 43871.19, quante: 3, rate: [] }],
    });
    expect(esitoProposta(r)).toBe("senza_documento");
  });

  it("una sola rata non è una somma di rate", () => {
    const r = uscita({
      importo: 1000,
      somme_rate: [{ fattura_id: "f", totale: 1000, quante: 1, rate: [{ id: "r", numero: 1, residuo: 1000 }] }],
    });
    expect(esitoProposta(r)).toBe("senza_documento");
  });

  it("un candidato singolo esatto vince sulla somma di rate", () => {
    const r = uscita({
      importo: 1000,
      candidati: [candidato({ residuo: 1000 })],
      somme_rate: [{ fattura_id: "f", totale: 1000, quante: 2, rate: [] }],
    });
    expect(esitoProposta(r)).toBe("chiudibile");
  });

  it("una distinta Ri.Ba. non si chiude contro un documento, nemmeno se l'importo torna", () => {
    const r = uscita({
      importo: 148321.05,
      natura: "riba",
      causale: "RITIRO DISPOSIZIONE ELETTRONICA RIBA PER N. 0043 DEL 30/09/2026",
      candidati: [candidato({ residuo: 148321.05 })],
    });
    expect(esitoProposta(r)).toBe("riba");
    expect(vaAlBancoDistinte(r)).toBe(true);
    expect(propostaUnica(r)).toBeNull();
  });

  it("la fattura si chiede solo a chi può averla", () => {
    const senzaDoc = (natura: NaturaUscita) => uscita({ importo: 500, natura, candidati: [] });
    expect(puoChiedereLaFattura(senzaDoc("bonifico"))).toBe(true);
    expect(puoChiedereLaFattura(senzaDoc("sdd"))).toBe(true);
    // Un F24, uno stipendio, un giroconto e le spese della banca non hanno una
    // fattura del fornitore da chiedere.
    expect(puoChiedereLaFattura(senzaDoc("tributi"))).toBe(false);
    expect(puoChiedereLaFattura(senzaDoc("stipendi"))).toBe(false);
    expect(puoChiedereLaFattura(senzaDoc("giroconto"))).toBe(false);
    expect(puoChiedereLaFattura(senzaDoc("spese_banca"))).toBe(false);
    // Senza fornitore non si sa a chi chiederla.
    expect(puoChiedereLaFattura(uscita({ importo: 500, fornitore_id: null, fornitore: null }))).toBe(false);
    // Con la proposta in mano non c'è niente da chiedere.
    expect(puoChiedereLaFattura(uscita({ importo: 500, candidati: [candidato({ residuo: 500 })] }))).toBe(false);
  });

  it("righeDaAbbinare non abbina più del movimento", () => {
    const r = uscita({ importo: 500 });
    const c = candidato({ residuo: 900, tipo: "scadenza" });
    expect(righeDaAbbinare(r, c)).toEqual([{ tipo: "scadenza", id: c.id, importo: 500 }]);
  });
});

describe("il riepilogo, che si legge senza aprire niente", () => {
  it("conta le quattro famiglie e i totali", () => {
    const righe = [
      uscita({ importo: 17325, candidati: [candidato({ residuo: 17325 })] }),
      uscita({ importo: 5000, candidati: [candidato({ residuo: 5000 }), candidato({ residuo: 5000 })] }),
      uscita({ importo: 1000, somme_rate: [{ fattura_id: "f", totale: 1000, quante: 2, rate: [] }] }),
      uscita({ importo: 148321.05, natura: "riba" }),
      uscita({ importo: 8920, candidati: [] }),
      uscita({ importo: 80, candidati: [] }),
    ];
    const r = riepilogoCoda(righe);
    expect(r).toMatchObject({
      righe: 6,
      chiudibili: 1,
      totaleChiudibili: 17325,
      piuCandidati: 1,
      sommaRate: 1,
      riba: 1,
      totaleRiba: 148321.05,
      senzaDocumento: 2,
      totaleSenzaDocumento: 9000,
      conFornitore: 6,
    });
    expect(r.totale).toBe(180646.05);
  });

  it("una coda vuota non dice niente di sbagliato", () => {
    expect(riepilogoCoda([])).toMatchObject({ righe: 0, totale: 0, chiudibili: 0, senzaDocumento: 0 });
  });
});

describe("i ricorrenti identici", () => {
  it("tre addebiti uguali dello stesso contratto fanno un gruppo", () => {
    // I tre SDD di leasing da 1.593,87 € di Vulcano: tre numeri di contratto
    // diversi, lo stesso scheletro di causale, lo stesso importo.
    const righe = [1, 2, 3].map((i) =>
      uscita({
        importo: 1593.87,
        data: `2026-${String(8 + i).padStart(2, "0")}-15`,
        natura: "sdd",
        fornitore_id: null,
        fornitore: null,
        causale: `ADDEBITO SDD FINANZIAMENTI Esempio Leasing S.p.A. N: 1179${i}4`,
        gruppo: "leasing-1593.87",
        gruppo_quanti: 3,
      }),
    );
    const gruppi = gruppiRicorrenti(righe);
    expect(gruppi).toHaveLength(1);
    expect(gruppi[0]).toMatchObject({ chiave: "leasing-1593.87", importo: 1593.87, totale: 4781.61 });
    expect(gruppi[0].righe.map((r) => r.data)).toEqual(["2026-09-15", "2026-10-15", "2026-11-15"]);
    // Senza fornitore riconosciuto il gruppo si chiama con le parole della causale.
    expect(gruppi[0].etichetta).toBe("ADDEBITO SDD FINANZIAMENTI Esempio Leasing");
  });

  it("col fornitore riconosciuto il gruppo porta il suo nome", () => {
    const righe = [1, 2].map(() =>
      uscita({ importo: 420, gruppo: "g", gruppo_quanti: 2, fornitore: "NOLEGGI ESEMPIO S.P.A." }),
    );
    expect(gruppiRicorrenti(righe)[0].etichetta).toBe("NOLEGGI ESEMPIO S.P.A.");
  });

  it("un movimento solo non è un ricorrente", () => {
    expect(gruppiRicorrenti([uscita({ importo: 420, gruppo: "g", gruppo_quanti: 1 })])).toEqual([]);
  });

  it("importi diversi non stanno nello stesso gruppo", () => {
    // La chiave del gruppo la fa il server e comprende l'importo: due VIACARD
    // di mesi diversi, con importi diversi, non si chiudono insieme.
    const righe = [
      uscita({ importo: 1512.41, gruppo: "viacard-1512.41", gruppo_quanti: 1, natura: "carta" }),
      uscita({ importo: 1291.65, gruppo: "viacard-1291.65", gruppo_quanti: 1, natura: "carta" }),
    ];
    expect(gruppiRicorrenti(righe)).toEqual([]);
  });

  it("una riga chiudibile in un clic ha già la sua strada e non entra in un gruppo", () => {
    const righe = [
      uscita({ importo: 500, gruppo: "g", gruppo_quanti: 2, candidati: [candidato({ residuo: 500 })] }),
      uscita({ importo: 500, gruppo: "g", gruppo_quanti: 2 }),
    ];
    // Resta una riga sola nel gruppo: non è più un gruppo.
    expect(gruppiRicorrenti(righe)).toEqual([]);
  });

  it("le distinte Ri.Ba. non si raggruppano: ognuna è la sua giornata", () => {
    const righe = [1, 2].map((i) =>
      uscita({ importo: 94856.62, natura: "riba", gruppo: "riba-94856.62", gruppo_quanti: 2, data: `2026-${String(8 + i).padStart(2, "0")}-10` }),
    );
    expect(gruppiRicorrenti(righe)).toEqual([]);
  });

  it("i gruppi più pesanti stanno davanti", () => {
    const righe = [
      ...[1, 2].map(() => uscita({ importo: 100, gruppo: "piccolo", gruppo_quanti: 2 })),
      ...[1, 2].map(() => uscita({ importo: 5000, gruppo: "grosso", gruppo_quanti: 2 })),
    ];
    expect(gruppiRicorrenti(righe).map((g) => g.chiave)).toEqual(["grosso", "piccolo"]);
  });
});

describe("etichettaCausale", () => {
  it("prende le prime parole e normalizza gli spazi", () => {
    expect(etichettaCausale("  PAGAMENTO   M.AV.- RAV PAGAMENTO NR 1 MAV-RAV DEL 30/11/2026 ")).toBe(
      "PAGAMENTO M.AV.- RAV PAGAMENTO NR",
    );
  });

  it("una causale vuota non diventa una frase", () => {
    expect(etichettaCausale(null)).toBe("");
    expect(etichettaCausale("   ")).toBe("");
  });
});

/**
 * La forma delle migrazioni: la coda legge e non scrive, le funzioni nuove
 * nascono chiuse, e la regola del fornitore in SQL è la stessa che il browser
 * usa nella causale.
 */
describe("le migrazioni della coda", () => {
  const sql = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");
  const coda = sql("20290716110000_uscite_senza_documento.sql");
  const chiuse = sql("20290716110100_uscite_senza_documento_chiuse.sql");

  it("la coda non scrive niente", () => {
    const corpo = coda.slice(coda.indexOf("create or replace function public.uscite_senza_documento"));
    for (const comando of [/\binsert\s+into\b/i, /\bupdate\s+public\./i, /\bdelete\s+from\b/i]) {
      expect(corpo).not.toMatch(comando);
    }
    expect(corpo).toContain("stable");
  });

  it("le funzioni nuove nascono chiuse, e si apre solo a chi serve", () => {
    for (const f of ["private.nome_chiave(text)", "private.uscita_natura(text, text)",
                     "public.uscite_senza_documento(uuid, integer)"]) {
      expect(coda).toContain(`revoke all on function ${f} from public, anon`);
    }
    expect(coda).toContain("grant execute on function public.uscite_senza_documento(uuid, integer) to authenticated, service_role");
    expect(chiuse).toContain("revoke all on function public.uscite_senza_documento_chiuse(uuid, integer) from public, anon");
    // Le due `private` restano senza GRANT: le chiama la funzione definer.
    expect(coda).not.toMatch(/grant execute on function private\./);
  });

  it("i permessi si chiedono prima di leggere i costi dei fornitori", () => {
    for (const f of [coda, chiuse]) {
      expect(f).toContain("private.bank_operativa_access(p_company_id, false)");
      expect(f).toContain("public.puo_gestire_scadenze(p_company_id) is not true");
    }
  });

  it("gli anticipi si calcolano una volta per azienda, non una per rata", () => {
    expect(coda).toContain("private.fornitore_residuo_rata_con_anticipi(r, ac.saldo)");
    expect(coda).toContain("private.anticipi_compensazioni_al(p_company_id, current_date)");
    // La versione a una chiamata per riga costava 4,8 secondi su Vulcano.
    expect(coda).not.toMatch(/private\.fornitore_residuo_rata\(r\)/);
  });

  it("l'autore della chiusura lo scrive un trigger, e si azzera alla riapertura", () => {
    expect(chiuse).toContain("before update of chiuso_senza_documento on public.bank_transactions");
    expect(chiuse).toContain("new.chiuso_senza_documento_da := null");
    expect(chiuse).toContain("new.chiuso_senza_documento_da := auth.uid()");
    // Una funzione di trigger non ha bisogno di definer né di EXECUTE.
    const trigger = chiuse.slice(
      chiuse.indexOf("function private.bank_tx_chiuso_senza_documento_autore"),
      chiuse.indexOf("drop trigger if exists"),
    );
    expect(trigger).not.toContain("security definer");
    expect(chiuse).toContain("revoke all on function private.bank_tx_chiuso_senza_documento_autore() from public, anon");
  });

  it("nome_chiave toglie le stesse forme societarie di chiave() nel browser", () => {
    const definizione = coda.slice(coda.indexOf("function private.nome_chiave"), coda.indexOf("comment on function private.nome_chiave"));
    for (const forma of ["srls", "srl", "spa", "snc", "sas"]) {
      expect(definizione).toContain(forma);
    }
  });
});
