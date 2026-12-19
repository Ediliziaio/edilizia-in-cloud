/**
 * «Importa da CSV» di Manutenzione: il file esportato rientra uguale, le righe esistenti si aggiornano per nome, gli errori
 * diventano righe scartate col motivo, chi non può creare impianti e interventi non li crea.
 */
import { describe, expect, it } from "vitest";
import { pianoImportazione, numeroDaTesto, totaleImportazione } from "@/pages/azienda/settings/ListinoManutenzione/importaCsv";
import { csvManutenzione } from "@/pages/azienda/settings/ListinoManutenzione/esportaCsv";

const caldaia = { id: "i1", company_id: "c", nome: "Caldaia a gas", icona: "🔥", ordine: 10, attivo: true };
const ordinaria = { id: "t1", company_id: "c", nome: "Manutenzione ordinaria", categoria: "manutenzione_ordinaria" as const, durata_stimata_h: 1, attivo: true };
const prezzo = {
  id: "p1", company_id: "c", tipo_impianto_id: "i1", tipo_intervento_id: "t1", prezzo_base: 120, iva_percentuale: 22,
  unita: "intervento", attivo: true, note: null as string | null, valido_dal: null as string | null, valido_al: null as string | null,
};
const dati = { tipiImpianto: [caldaia], tipiIntervento: [ordinaria], listino: [prezzo] };
const admin = { puoCreareTipi: true };

describe("Manutenzione: importa da CSV", () => {
  it("il file esportato rientra: tutto da aggiornare, niente di nuovo, niente scartato", () => {
    for (const scheda of ["impianti", "interventi", "prezzi"] as const) {
      const p = pianoImportazione(scheda, "﻿" + csvManutenzione(scheda, dati), dati, admin);
      expect(p.errore).toBeUndefined();
      expect(p.scartate).toEqual([]);
      expect(p.impiantiNuovi.length + p.interventiNuovi.length + p.prezziNuovi.length).toBe(0);
      expect(totaleImportazione(p)).toBe(1);
    }
  });

  it("un prezzo cambiato aggiorna quello esistente; un impianto nuovo si crea, attivo", () => {
    const testo = "Impianto;Intervento;Prezzo;IVA %;Unità\ncaldaia A GAS;Manutenzione ordinaria;1.250,50;10;Ora\nPompa di calore;Manutenzione ordinaria;90;;\n";
    const p = pianoImportazione("prezzi", testo, dati, admin);
    expect(p.prezziAggiornati).toEqual([{ id: "p1", impianto: "Caldaia a gas", intervento: "Manutenzione ordinaria", prezzo_base: 1250.5, iva_percentuale: 10, unita: "ora" }]);
    expect(p.impiantiNuovi).toEqual([{ nome: "Pompa di calore" }]);
    expect(p.prezziNuovi).toEqual([{ impianto: "Pompa di calore", intervento: "Manutenzione ordinaria", prezzo_base: 90, iva_percentuale: 22, unita: "intervento" }]);
  });

  it("chi non è amministratore non crea impianti: la riga si scarta e dice perché", () => {
    const p = pianoImportazione("prezzi", "Impianto,Intervento,Prezzo\nPompa di calore,Manutenzione ordinaria,90\n", dati, { puoCreareTipi: false });
    expect(p.impiantiNuovi).toEqual([]);
    expect(p.scartate).toEqual([{ riga: 2, motivo: "l'impianto «Pompa di calore» non c'è: lo aggiunge l'amministratore" }]);
  });

  it("righe sbagliate: scartate col numero di riga e il motivo", () => {
    const testo = [
      "Impianto;Intervento;Prezzo;IVA %;Unità;Valido dal",
      "Caldaia a gas;Manutenzione ordinaria;abc;;;",
      "Caldaia a gas;Manutenzione ordinaria;10;21;;",
      "Caldaia a gas;Manutenzione ordinaria;10;;litri;",
      "Caldaia a gas;Manutenzione ordinaria;10;;;31/02/2026",
      ";Manutenzione ordinaria;10;;;",
    ].join("\n");
    const p = pianoImportazione("prezzi", testo, dati, admin);
    expect(p.scartate.map((s) => s.riga)).toEqual([2, 3, 4, 5, 6]);
    expect(p.scartate[0].motivo).toBe("prezzo non valido «abc»");
    expect(p.scartate[1].motivo).toMatch(/^IVA non valida «21»/);
    expect(p.scartate[2].motivo).toMatch(/^unità sconosciuta «litri»/);
    expect(p.scartate[3].motivo).toBe("data «valido dal» non valida «31/02/2026»");
    expect(totaleImportazione(p)).toBe(0);
  });

  it("interventi: categoria dal nome leggibile, stato a parole; una colonna obbligatoria mancante ferma tutto", () => {
    const p = pianoImportazione("interventi", "Nome;Categoria;Durata stimata (h);Stato\nRiparazione;Guasto;2,5;Disattivato\n", dati, admin);
    expect(p.interventiNuovi).toEqual([{ nome: "Riparazione", categoria: "guasto", durata_stimata_h: 2.5, attivo: false }]);
    expect(pianoImportazione("impianti", "Icona;Ordine\n🔥;1\n", dati, admin).errore).toMatch(/^Manca la colonna «Nome»/);
    expect(pianoImportazione("impianti", "", dati, admin).errore).toBe("Il file è vuoto o non è un CSV.");
  });

  it("i numeri all'italiana", () => {
    expect([numeroDaTesto("1.234,56"), numeroDaTesto("€ 12,5"), numeroDaTesto("12.5"), numeroDaTesto(""), numeroDaTesto("x")])
      .toEqual([1234.56, 12.5, 12.5, null, NaN]);
  });
});
