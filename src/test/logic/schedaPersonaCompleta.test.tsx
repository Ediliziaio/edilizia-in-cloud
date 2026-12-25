import { expect, it, vi } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { SchedaPersonaPDF } from "@/components/personale/SchedaPersonaPDF";
import { conDocumenti, documentiMancanti, DOCUMENTI_SCELTI } from "@/lib/personale/documentiRichiesti";
import { minutiTimbrati } from "@/lib/personale/minutiTimbrati";
import { datiSchedaPersona } from "@/lib/personale/scaricaSchedaPersona";
import { storiaPersona } from "@/lib/personale/storiaPersona";
import type { HrProfilo } from "@/types/hr";
import type { HrDocumento } from "@/types/hrDocumenti";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.setConfig({ testTimeout: 120_000 });

const manca = (p: Partial<HrProfilo>, presenti: string[], richiesti = conDocumenti([])) => documentiMancanti({ attivo: true, ...p }, new Set(presenti), richiesti).map((d) => d.etichetta);

it("documenti obbligatori: dipendono dal lavoro, e finché non sono letti non manca niente", () => {
  expect(manca({}, [])).toEqual(["Documento d'identità"]);
  expect(manca({ lavora_in_cantiere: true }, ["patente"])).toEqual(["Visita medica", "Corso sicurezza"]);
  expect(manca({ lavora_in_cantiere: true }, ["documento_identita", "idoneita", "corso_sicurezza"])).toEqual([]);
  const tutti = ["doc:contratto", "doc:unilav", "doc:durc"];
  expect(manca({ tipo_contratto: "partita_iva" }, [], tutti)).toEqual(["DURC"]);
  expect(manca({ tipo_contratto: "indeterminato" }, [], tutti)).toEqual(["Contratto", "Unilav"]);
  expect(manca({ attivo: false }, [])).toEqual([]);
  expect(documentiMancanti({ attivo: true }, undefined, conDocumenti([]))).toEqual([]);
});

it("chi ha scelto i dati prima dei documenti riceve i consigliati; chi li ha tolti non li ritrova", () => {
  expect(conDocumenti(["iban"])).toEqual(["iban", "doc:documento_identita", "doc:visita_medica", "doc:corso_sicurezza"]);
  expect(conDocumenti(["iban", DOCUMENTI_SCELTI])).toEqual(["iban", DOCUMENTI_SCELTI]);
});

it("ore timbrate: giornata aperta, in pausa, chiusa e ripresa", () => {
  const t = (tipo: string, ora: string) => ({ tipo, timestamp: `2026-12-24T${ora}:00Z` });
  const alle = (ora: string) => new Date(`2026-12-24T${ora}:00Z`).getTime();
  const mattina = [t("entrata", "08:00"), t("pausa_inizio", "12:00")];
  expect(minutiTimbrati([], alle("09:00"))).toBe(0);
  expect(minutiTimbrati(mattina.slice(0, 1), alle("09:30"))).toBe(90);
  expect(minutiTimbrati(mattina, alle("12:45"))).toBe(240);
  const chiusa = [...mattina, t("pausa_fine", "13:00"), t("uscita", "17:00")];
  // Prima a giornata chiusa si leggeva 0.
  expect(minutiTimbrati(chiusa, alle("23:00"))).toBe(480);
  expect(minutiTimbrati([...chiusa, t("entrata", "18:00")], alle("18:30"))).toBe(510);
  expect(minutiTimbrati([...mattina, t("uscita", "12:30")], alle("20:00"))).toBe(240);
  expect(minutiTimbrati([t("entrata", "08:01")], alle("08:00"))).toBe(0);
});

it("storia: dal più recente, il costo dice da quanto a quanto, il futuro non c'è ancora", () => {
  const s = storiaPersona({
    persona: { data_assunzione: "2024-03-01", data_cessazione: "2027-06-30" }, oggi: "2026-12-25",
    costi: [{ id: "2", valido_dal: "2026-05-01", costo_orario: 26 }, { id: "1", valido_dal: "-infinity", costo_orario: 24 }],
    documenti: [{ id: "d", titolo: "", categoria: "unilav", created_at: "2026-11-30T23:30:00Z" }],
    dpi: [{ id: "x", dpi_type: "scarpe_antinfortunistiche", consegna_date: "2026-02-01", return_date: "2026-03-01" }],
    cantieri: [{ id: "c", nome: "Via Po", dal: "2027-01-10" }, { id: "e", nome: "Via Roma", dal: "2026-04-01" }],
    squadra: { nome: "Squadra A", dal: "2026-06-01T08:00:00Z" },
  }, (n) => `${n} €`, (c) => c.toUpperCase());
  expect(s.map((f) => `${f.data} ${f.testo.replace(/\{(\w+)\}/g, (_, k: string) => f.valori![k])}`)).toEqual([
    "2026-12-01 Documento aggiunto: UNILAV", "2026-06-01 Entra in squadra: Squadra A", "2026-05-01 Costo orario da 24 € a 26 €", "2026-04-01 In cantiere: Via Roma",
    "2026-03-01 DPI restituito: Scarpe antinfortunistiche", "2026-02-01 DPI consegnato: Scarpe antinfortunistiche", "2024-03-01 Assunzione",
  ]);
});

it("la scheda stampata porta dati, scadenze e ciò che manca; mai IBAN, stipendio o note", async () => {
  const p = { id: "a", company_id: "az", nome: "Anna", cognome: "Bianchi", mansione: "Muratore", codice_fiscale: "BNCNNA80A41H501X", tipo_contratto: "indeterminato", data_assunzione: "2024-03-01",
    iban: "IT60X0542811101000000123456", note: "nota riservata", stipendio_lordo: 1987, contatto_emergenza_nome: "Luca", contatto_emergenza_telefono: "333 1" } as unknown as HrProfilo;
  const doc = (id: string, titolo: string, data_scadenza: string) => ({ id, hr_profilo_id: "a", categoria: "visita_medica", titolo, data_scadenza, alert_giorni_prima: 30 }) as unknown as HrDocumento;
  const dati = datiSchedaPersona(p, [doc("1", "Visita medica 2020", "2020-01-01")], "Torino", ["Corso sicurezza"]);
  const pdf = await getDocument({ data: new Uint8Array(await renderToBuffer(<SchedaPersonaPDF {...dati} companyId="az" azienda={{ name: "Edil Srl" }} stampata="25/12/2026" />)) }).promise;
  const t = (await (await pdf.getPage(1)).getTextContent()).items.map((x) => ("str" in x ? x.str : "")).join(" ").replace(/\s+/g, " ");
  for (const x of ["Edil Srl", "Anna Bianchi", "BNCNNA80A41H501X", "1 mar 2024", "Indeterminato", "Torino", "Luca · 333 1", "Visita medica 2020", "1 gen 2020", "Scaduto", "Mancano: Corso sicurezza"]) expect(t).toContain(x);
  for (const x of ["IT60", "riservata", "1987", "1.987"]) expect(t).not.toContain(x);
  expect(pdf.numPages).toBe(1);
});
