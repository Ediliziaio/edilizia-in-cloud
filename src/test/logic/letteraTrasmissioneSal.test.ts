// La lettera di trasmissione del SAL di contratto: gli importi vengono dal SAL, il testo dall'utente.
// Esempio con numeri inventati, della stessa forma di un caso vero: contratto già in parte
// contabilizzato fuori dal gestionale, e un SAL che supera il residuo restando nel quinto.
import { describe, expect, it } from "vitest";
import {
  destinatarioPredefinito,
  completaLettera, htmlLettera, leggiLettera, letteraPredefinita, numeriLettera, testiPredefiniti,
  type AziendaLettera,
} from "@/lib/orders/generali/letteraTrasmissione";
import { CONTRATTO_VUOTO, type SalContratto } from "@/lib/orders/generali/contratto";
import { salLetteraDaVerbale } from "@/lib/orders/salLettera";

const sal = (p: Partial<SalContratto> = {}): SalContratto => ({
  id: "s1", numero: 1, stato: "emesso", data: "2026-12-07", note: null,
  cumulativo: 17500, dal: "2026-10-24", al: "2026-12-02", precedente: 0, lordo: 17500,
  ritenutaPct: 0.5, ritenuta: 87.5, recuperoPct: 0, recupero: 0, netto: 17412.5,
  diContratto: true, registro: null, firma: null, voci: [], ...p,
});
const contratto = { ...CONTRATTO_VUOTO, importoBase: 89473.68, ribassoPct: 5, cig: "AB12345678", riferimento: "Determina n. 100 del 01/10/2026", splitPayment: true };
const commessa = { codice: "O-0001", nome: "Servizio di manutenzione 2026", cliente: "Comune di Esempio" };
const azienda: AziendaLettera = {
  nome: "Impresa Esempio S.r.l.", indirizzo: "Via Roma 1, 25100 Brescia, BS", citta: "Brescia", partitaIva: "01234567890", codiceFiscale: "01234567890",
  pec: "impresa@pec.it", email: "info@impresa.it", telefono: null, logoUrl: null, colore: "#15803D",
};

describe("numeri della lettera", () => {
  it("contabilità fuori dal gestionale: residuo ed eccedenza come nel quadro scritto a mano", () => {
    const n = numeriLettera(sal(), 85000, 67500);
    expect(n.precedenti).toBe(67500);
    expect(n.residuo).toBe(17500);
    expect(n.eccedenza).toBe(0);
    const oltre = numeriLettera(sal({ lordo: 20000, netto: 19900, ritenuta: 100 }), 85000, 67500);
    expect(oltre.eccedenza).toBe(2500);
    expect(oltre.eccedenzaPct).toBe(2.94);
    expect(oltre.quinto).toBe(17000);
  });

  it("i SAL del gestionale prima di questo si sommano alle contabilità esterne", () => {
    const n = numeriLettera(sal({ numero: 2, precedente: 10000, cumulativo: 15000, lordo: 5000 }), 85000, 20000);
    expect(n.precedenti).toBe(30000);
    expect(n.residuo).toBe(55000);
  });

  it("senza importo del contratto niente residuo né eccedenza", () => {
    const n = numeriLettera(sal(), null, 0);
    expect(n.residuo).toBeNull();
    expect(n.eccedenza).toBe(0);
  });
});

describe("prima stesura", () => {
  it("oggetto, periodo, riferimento e allegato dal SAL e dal contratto", () => {
    const l = letteraPredefinita({ sal: sal(), contratto, commessa, azienda, oggi: "2026-12-07" });
    expect(l.oggetto).toBe("Servizio di manutenzione 2026 – CIG AB12345678 – Trasmissione dello stato di avanzamento n. 1");
    expect(l.apertura).toContain("dal 24/10/2026 al 02/12/2026");
    expect(l.apertura).toContain("Determina n. 100 del 01/10/2026");
    expect(l.allegati).toContain("n. 1 del 07/12/2026");
    expect(l.luogo).toBe("Brescia");
    expect(l.destinatario).toBe("Spett.le\nComune di Esempio");
    expect(l.ruoloFirmatario).toBe("Il Legale Rappresentante");
  });

  it("la lettera del SAL successivo riprende i dati fissi dell'ultima", () => {
    const prima = { destinatario: "Spett.le\nCOMUNE\nUfficio tecnico", firmatario: "Mario Rossi", precedentiEsterni: 67500, luogo: "Castel Mella", mostraQuadro: false };
    const l = letteraPredefinita({ sal: sal({ numero: 2 }), contratto, commessa, azienda, precedente: prima, oggi: "2027-01-15" });
    expect(l).toMatchObject(prima);
    expect(l.data).toBe("2027-01-15");
    expect(l.apertura).toContain("contabilità precedenti, pari a 67.500,00 €");
  });

  it("«Rigenera il testo» rifà solo i testi", () => {
    const t = testiPredefiniti({ sal: sal(), contratto: null, commessa, precedentiEsterni: 0, data: "2026-12-07" });
    expect(Object.keys(t).sort()).toEqual(["allegati", "apertura", "chiusura", "oggetto"]);
    expect(t.oggetto).toBe("Servizio di manutenzione 2026 – Trasmissione dello stato di avanzamento n. 1");
  });
});

describe("salvataggio", () => {
  it("legge il jsonb tollerando campi sbagliati e completa con la stesura standard", () => {
    const salvata = leggiLettera({ oggetto: "Oggetto mio", precedentiEsterni: "12,5", firmatario: 3, mostraQuadro: false });
    expect(salvata).toEqual({ oggetto: "Oggetto mio", mostraQuadro: false });
    const partenza = letteraPredefinita({ sal: sal(), contratto, commessa, azienda, oggi: "2026-12-07" });
    const l = completaLettera(salvata, partenza);
    expect(l.oggetto).toBe("Oggetto mio");
    expect(l.apertura).toBe(partenza.apertura);
    expect(leggiLettera(null)).toBeNull();
    expect(leggiLettera([])).toBeNull();
  });
});

describe("HTML", () => {
  const l = letteraPredefinita({ sal: sal({ lordo: 20000, netto: 19900, ritenuta: 100 }), contratto, commessa, azienda, precedente: { precedentiEsterni: 67500 }, oggi: "2026-12-07" });
  const n = numeriLettera(sal({ lordo: 20000, netto: 19900, ritenuta: 100 }), 85000, 67500);

  it("importi, eccedenza nel quinto e scissione dei pagamenti", () => {
    const h = htmlLettera(l, n, azienda, { splitPayment: true });
    expect(h).toContain("85.000,00 €");
    expect(h).toContain("Disponibilità residua prima della presente contabilità");
    // Con l'eccedenza il residuo dopo sarebbe negativo: non si scrive.
    expect(h).not.toContain("Disponibilità residua dopo");
    expect(h).toContain("2.500,00 €");
    expect(h).toContain("rientra nel quinto d'obbligo");
    expect(h).toContain("− 100,00 €");
    expect(h).toContain("19.900,00 €");
    expect(h).toContain("scissione dei pagamenti");
    expect(h).toContain("Brescia, 07/12/2026");
  });

  it("niente quadro se lo si spegne, niente script dall'editor, testo del destinatario scappato", () => {
    const h = htmlLettera({ ...l, mostraQuadro: false, apertura: '<p>ok</p><script>alert(1)</script><img src=x onerror="alert(2)">', destinatario: "Spett.le\n<Comune>" }, n, azienda);
    expect(h).not.toContain("Quadro economico");
    expect(h).not.toContain("<script");
    expect(h).not.toContain("onerror");
    expect(h).toContain("Spett.le<br/>&lt;Comune&gt;");
  });

  it("i colori sono quelli del verbale: il blu di fabbrica non conta, il secondario tinge il filetto (23/12/2026)", () => {
    const stile = (x: Partial<AziendaLettera>) => {
      const h = htmlLettera(l, n, { ...azienda, ...x });
      return [h.match(/h2 \{[^}]*color: (#\w{6})/)![1], h.match(/border-bottom: 1\.5pt solid (#\w{6})/)![1]];
    };
    expect(stile({})).toEqual(["#15803D", "#15803D"]);
    // «#1E40AF» è il valore con cui nasce la colonna: nessuno l'ha scelto, e il verbale usa il suo blu.
    expect(stile({ colore: "#1E40AF" })).toEqual(["#1E3A5F", "#1E3A5F"]);
    expect(stile({ colore: null })).toEqual(["#1E3A5F", "#1E3A5F"]);
    expect(stile({ colore: "#1E40AF", coloreSecondario: "#B45309" })).toEqual(["#1E40AF", "#B45309"]);
  });

  it("nell'oggetto il numero del SAL non resta solo sulla riga dopo", () => {
    expect(htmlLettera(l, n, azienda)).toContain("stato di avanzamento n.&nbsp;1");
  });

  it("Word: namespace Office e pagina A4", () => {
    const h = htmlLettera(l, n, azienda, { formato: "word" });
    expect(h).toContain('xmlns:w="urn:schemas-microsoft-com:office:word"');
    expect(h).toContain("div.Section1");
  });
});

describe("SAL di una commessa qualsiasi", () => {
  const cert = (p: Record<string, unknown>) => ({
    lavori_contrattuali: 0, varianti: 0, ritenuta_pct: 5, ritenuta: 0, recupero_anticipazione: 0, altre_detrazioni: 0,
    acconti_precedenti: 0, rinviato: 0, netto: 0, ...p,
  });
  const v1 = { id: "a", numero_sal: 1, stato: "emesso", importo_totale: 10000, data_emissione: "2026-11-01",
    sal_certificati: cert({ lavori_contrattuali: 10000, ritenuta: 500, netto: 9500 }) };
  const v2 = { id: "b", numero_sal: 2, stato: "bozza", importo_totale: 25000, data_emissione: "2026-12-07",
    sal_certificati: [cert({ lavori_contrattuali: 25000, ritenuta: 1250, altre_detrazioni: 300, altre_detrazioni_nota: "penale", acconti_precedenti: 9500, rinviato: 0.5, netto: 13949.5 })] };

  it("lavori e trattenute del periodo dal certificato cumulativo; le righe tornano col netto", () => {
    const s = salLetteraDaVerbale(v2, [v1, v2]);
    expect(s).toMatchObject({ numero: 2, precedente: 10000, lordo: 15000, ritenuta: 750, altreDetrazioni: 300, netto: 13949.5, al: "2026-12-07" });
    const n = numeriLettera(s, 100000, 0);
    expect(n.arrotondamento).toBe(-0.5);
    const h = htmlLettera(letteraPredefinita({ sal: s, contratto: null, commessa, azienda, oggi: "2026-12-07" }), n, azienda, { pubblico: false });
    expect(h).toContain("Altre detrazioni (penale)");
    expect(h).toContain("Arrotondamento");
    expect(h).not.toContain("D.Lgs. 36/2023");
  });

  it("acconti pari al lordo dei SAL prima: le trattenute cumulative sono tutte di questo certificato", () => {
    const c2 = { ...v2, sal_certificati: cert({ lavori_contrattuali: 25000, ritenuta: 1250, acconti_precedenti: 10000, netto: 13750 }) };
    const s = salLetteraDaVerbale(c2, [v1, c2]);
    expect(s).toMatchObject({ lordo: 15000, ritenuta: 1250, netto: 13750 });
    expect(numeriLettera(s, null, 0).arrotondamento).toBe(0);
  });

  it("senza certificato il netto è la quota nuova, senza trattenute", () => {
    const senza = { ...v2, sal_certificati: null as unknown };
    const s = salLetteraDaVerbale(senza, [v1, senza]);
    expect(s).toMatchObject({ lordo: 15000, ritenuta: 0, recupero: 0, netto: 15000 });
    expect(numeriLettera(s, null, 0).arrotondamento).toBe(0);
  });
});

describe("committente privato e SAL in bozza", () => {
  it("privato: niente Direttore dei lavori né certificato chiesto all'ente, si chiede il pagamento", () => {
    const tx = testiPredefiniti({ sal: sal(), contratto: null, commessa, precedentiEsterni: 0, data: "2026-12-07", pubblico: false });
    expect(tx.chiusura).not.toContain("Direttore dei lavori");
    expect(tx.chiusura).toContain("Si chiede il pagamento");
    expect(testiPredefiniti({ sal: sal(), contratto: null, commessa, precedentiEsterni: 0, data: "2026-12-07" }).chiusura).toContain("certificato di pagamento");
  });

  it("in bozza l'allegato non porta la data del verbale, che fissa l'emissione", () => {
    const tx = testiPredefiniti({ sal: { ...sal(), bozza: true }, contratto: null, commessa, precedentiEsterni: 0, data: "2026-12-07" });
    expect(tx.allegati).toContain("n. 1.");
    expect(tx.allegati).not.toContain("07/12/2026");
  });
});

describe("residuo dopo il SAL", () => {
  it("se il SAL ci sta, la lettera dice anche quanto resta dopo", () => {
    const s1 = sal({ lordo: 919.09, netto: 914.49, ritenuta: 4.6 });
    const l1 = letteraPredefinita({ sal: s1, contratto, commessa, azienda, oggi: "2026-12-07" });
    const h = htmlLettera(l1, numeriLettera(s1, 57000, 0), azienda, {});
    expect(h).toContain("Disponibilità residua dopo la presente contabilità");
    expect(h).toContain("56.080,91 €");
  });
});

describe("destinatario", () => {
  const scheda = { nome: "Edil Costruzioni Rossi S.r.l.", indirizzo: "Via Manzoni 45", cittaRiga: "20121 Milano (MI)" };
  it("commessa senza nome del cliente: nome e indirizzo dalla scheda", () => {
    expect(destinatarioPredefinito({ cliente: null }, scheda)).toBe("Spett.le\nEdil Costruzioni Rossi S.r.l.\nVia Manzoni 45\n20121 Milano (MI)");
  });
  it("il nome scritto sulla commessa vince", () => {
    expect(destinatarioPredefinito({ cliente: "Comune di Esempio" }, null)).toBe("Spett.le\nComune di Esempio");
  });
  it("senza nome da nessuna parte resta «Spett.le», senza un indirizzo orfano", () => {
    expect(destinatarioPredefinito({ cliente: " " }, { nome: null, indirizzo: "Via X 1", cittaRiga: null })).toBe("Spett.le");
  });
  it("la prima stesura usa la scheda; una lettera precedente vince su tutto", () => {
    const base: Parameters<typeof letteraPredefinita>[0] = { sal: sal(), contratto: null, commessa: { ...commessa, cliente: null }, azienda: null, oggi: "2026-12-07", cliente: scheda };
    expect(letteraPredefinita(base).destinatario).toContain("Edil Costruzioni Rossi");
    expect(letteraPredefinita({ ...base, precedente: { destinatario: "Spett.le\nAltro" } }).destinatario).toBe("Spett.le\nAltro");
  });
});
