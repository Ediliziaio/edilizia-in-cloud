import { carattereControlloCF } from "../../../supabase/functions/_shared/italianFiscalValidation";
import { describe, expect, it } from "vitest";
import { abbinaPersona, differenzeElenco, differenzeUnilav, leggiElencoDipendenti, leggiUnilav, type ProfiloPerContratti } from "@/lib/paghe/lettoreUnilav";

const assunzione = [
  "Ricevuta Comunicazione Obbligatoria Online", "Comunicazione Obbligatoria Unificato UniLav",
  "Numero Protocollo | 02145725", "Data invio | 04/10/2024 17:06:29",
  "Sezione 1 - Datore di lavoro", "Codice Fiscale | 08959561211", "Nome | ROSARIO", "Cognome | RUSSO",
  "Sezione 2 - Lavoratore", "Codice fiscale | DRSRSR79P03F839K", "Cognome | DE ROSA", "Nome | ROSARIO",
  "Sezione 4 - Inizio", "Data inizio | 07/10/2024",
  "Tipologia contrattuale | A.03.09 - APPRENDISTATO PROFESSIONALIZZANTE O CONTRATTO DI MESTIERE",
  "Data fine periodo formativo | 06/10/2027", "CCNL | 1200 - EDILIZIA - Industria",
  "Livello Inquadramento | 000008 - QUALIFICATO - 1", "Qualifica professionale | 6.1.3.2.4.6 - pavimentatore in materiale plastico",
  "Retribuzione | 20433", "Sezione 8 - Dati invio", "Data invio | 04/10/2024 17:06:29",
];
const trasformazione = [
  "Comunicazione Obbligatoria Unificato UniLav", "Numero Protocollo | 01177616", "Data invio | 05/06/2024 13:24:32",
  "Sezione 2 - Lavoratore", "Codice fiscale | DMINTN69S27F839Z", "Cognome | DI MAIO", "Nome | ANTONIO",
  "Sezione 6 - Trasformazione", "Sezione 6.1 - Dati Trasformazione", "Data trasformazione | 31/05/2024",
  "Sezione 6.2 - Dati Rapporto", "Data inizio | 13/01/2023", "Tipologia contrattuale | A.01.00 - LAVORO A TEMPO INDETERMINATO",
  "Livello Inquadramento | 000008 - QUALIFICATO - 1",
];

const profilo = (patch: Partial<ProfiloPerContratti> = {}): ProfiloPerContratti => ({
  id: "p1", nome: "ROSARIO", cognome: "DE ROSA", codice_fiscale: "DRSRSR79P03F839K",
  data_assunzione: "2024-10-07", data_cessazione: "2027-10-06", tipo_contratto: "apprendistato", livello_ccnl: "1", mansione: "pavimentista", ...patch,
});

describe("UniLav", () => {
  it("legge il lavoratore (non il datore), le date e il tipo di rapporto", () => {
    expect(leggiUnilav(assunzione)).toMatchObject({
      protocollo: "02145725", dataInvio: "2024-10-04", codiceFiscale: "DRSRSR79P03F839K", cognome: "DE ROSA", nome: "ROSARIO",
      comunicazione: "assunzione", tipoRapporto: "apprendistato", dataInizio: "2024-10-07", dataFine: "2027-10-06", livello: "1",
      qualifica: "pavimentatore in materiale plastico", retribuzione: 20433,
    });
  });
  it("una trasformazione porta la data originale d'inizio e quella della trasformazione", () => {
    expect(leggiUnilav(trasformazione)).toMatchObject({ comunicazione: "trasformazione", tipoRapporto: "indeterminato", dataInizio: "2023-01-13", dataTrasformazione: "2024-05-31", dataFine: null });
  });
});

describe("confronto con la scheda: solo segnalare", () => {
  it("scheda uguale al documento → nessuna differenza", () => {
    expect(differenzeUnilav(leggiUnilav(assunzione), profilo())).toEqual([]);
  });
  it("segnala ogni campo diverso, senza modificare niente", () => {
    const p = profilo({ data_assunzione: "2024-10-08", livello_ccnl: "2", tipo_contratto: "indeterminato" });
    const copia = JSON.stringify(p);
    const d = differenzeUnilav(leggiUnilav(assunzione), p);
    expect(d.map((x) => x.campo)).toEqual(["Data di assunzione", "Tipo di contratto", "Livello CCNL"]);
    expect(d[0]).toEqual({ campo: "Data di assunzione", scheda: "2024-10-08", documento: "2024-10-07" });
    expect(JSON.stringify(p)).toBe(copia);
  });
  it("un indeterminato con una data di fine in scheda è una differenza", () => {
    const d = differenzeUnilav(leggiUnilav(trasformazione), profilo({ codice_fiscale: "DMINTN69S27F839Z", data_assunzione: "2023-01-13", tipo_contratto: "indeterminato", data_cessazione: "2030-01-01" }));
    expect(d).toEqual([{ campo: "Fine contratto", scheda: "2030-01-01", documento: "nessuna (tempo indeterminato)" }]);
  });
});

describe("elenco dipendenti", () => {
  const foglio = [
    ["ELENCO DIPENDENTI "], [], ["CONTRATTO COLLETTIVO NAZIONALE ", null, "CCNL 1200"],
    ["NOME", "QUALIFICA", "MANSIONE", "DATA ASSUNZIONE ", "SCADENZA "],
    ["RUSSO ROSARIO", "AMMINISTRATORE "],
    ["DI MAIO ANTONIO", "Operaio", "manovale edile", new Date("2023-01-13T00:00:00.000Z"), "INDETERMINATO"],
    ["DE ROSA ROSARIO", "Apprendista", "PAVIMENTISTA", new Date("2024-10-07T00:00:00.000Z"), new Date("2027-10-06T00:00:00.000Z")],
    ["XHEMALI ERMAL", "Operaio", "manovale edile", new Date("2026-05-20T00:00:00.000Z"), "INDETERMINATO "],
  ];
  it("legge le righe sotto l'intestazione, anche senza date", () => {
    const r = leggiElencoDipendenti(foglio);
    expect(r).toHaveLength(4);
    expect(r[0]).toMatchObject({ nome: "RUSSO ROSARIO", dataAssunzione: null, scadenza: null });
    expect(r[1]).toMatchObject({ dataAssunzione: "2023-01-13", indeterminato: true, scadenza: null });
    expect(r[2]).toMatchObject({ mansione: "PAVIMENTISTA", scadenza: "2027-10-06" });
  });
  it("la mansione si confronta senza badare alle maiuscole", () => {
    const r = leggiElencoDipendenti(foglio)[2];
    expect(differenzeElenco(r, profilo())).toEqual([]);
  });
  it("un foglio senza intestazione «NOME» non dà righe", () => {
    expect(leggiElencoDipendenti([["a", "b"]])).toEqual([]);
  });
});

describe("abbinamento", () => {
  const profili = [profilo(), profilo({ id: "p2", cognome: "NEZIRI", nome: "KLODIAN", codice_fiscale: "NZRKDN88H29Z100U" }), profilo({ id: "p3", cognome: "NURA", nome: "ALEKSANDER", codice_fiscale: null })];
  it("per codice fiscale soltanto se valido e univoco", () => {
    const cf = "TSTNNA90A41H501" + carattereControlloCF("TSTNNA90A41H501");
    const persona = { ...profili[1], codice_fiscale: cf };
    const doc = { codiceFiscale: cf, nome: "?" };
    expect(abbinaPersona(doc, [persona])).toMatchObject({ per: "codice_fiscale", profilo: { id: "p2" } });
    expect(abbinaPersona(doc, [persona, { ...persona, id: "altro" }])).toBeNull();
  });
  it("non abbina il solo nome", () => expect(abbinaPersona({ nome: "ROSARIO DE ROSA" }, profili)).toBeNull());
  it("non abbina un nome simile", () => expect(abbinaPersona({ nome: "NEZIRI KOLDIAN" }, profili)).toBeNull());
  it("uno sconosciuto resta senza abbinamento", () => expect(abbinaPersona({ nome: "BIANCHI MARIO" }, profili)).toBeNull());
});
