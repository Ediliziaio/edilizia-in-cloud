import JSZip from "jszip";
import { beforeEach, expect, it, vi } from "vitest";
import { cartelle, esportaClienti, nomeSicuro } from "@/lib/commercialista/esportazioniStudio";

const f = vi.hoisted(() => ({ vendite: vi.fn(), registro: vi.fn(), zipSdi: vi.fn(), xlsx: vi.fn(), tabelle: {} as Record<string, unknown[]>, puoLeggere: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: async () => ({ data: f.puoLeggere, error: null as unknown }),
  from: (nome: string) => {
    const q: Record<string, unknown> = new Proxy({}, { get: (_t, k) => (k === "then" ? (ok: (r: unknown) => void) => ok({ data: f.tabelle[nome] ?? [], error: null }) : () => q) });
    return q;
  },
} }));
vi.mock("@/lib/fatturazione/leggiDocumentiIva", () => ({ leggiDocumentiIva: f.vendite }));
vi.mock("@/lib/fatturazione/caricaRegistroVendite", () => ({ caricaRegistroVendite: f.registro }));
vi.mock("@/lib/fatturazione/scaricaXml", () => ({ zipOriginaliSdi: f.zipSdi }));
vi.mock("@/lib/controlloGestione/exportXlsx", () => ({ creaXlsx: f.xlsx }));

const fattura = (c: Record<string, unknown> = {}) => ({ id: "v", origine: "nativa", stato: "consegnata", tipo: "fattura", numero: "1", data_emissione: "2026-11-05", cliente_snapshot: { ragione_sociale: "Rossi" }, imponibile_totale: 100, iva_totale: 22, totale_documento: 122, riepilogo_iva: [{ aliquota: 22, imponibile: 100, imposta: 22 }], esigibilita_iva: "I", sdi_stato: "consegnata", ...c });
const base = { dal: "2026-11-01", al: "2026-11-30" };
const due = [{ id: "a", nome: "Alfa" }, { id: "b", nome: "Beta" }];
beforeEach(() => { vi.resetAllMocks(); f.puoLeggere = true; f.tabelle = {}; f.vendite.mockResolvedValue([fattura()]); f.xlsx.mockResolvedValue(new Blob(["x"])); });

it("se un cliente ha i registri bloccati gli altri escono, e l'esito lo racconta", async () => {
  f.vendite.mockImplementation(async (id: string) => { if (id === "a") throw new Error("Documenti potenzialmente sovrapposti: verifica"); return [fattura()]; });
  const r = await esportaClienti({ ...base, clienti: due, cosa: new Set(["vendite"]) });
  expect(r.esiti.map((e) => e.stato)).toEqual(["errore", "ok"]);
  expect(r.esiti[0].dettaglio).toContain("doppioni");
  const zip = await JSZip.loadAsync(await r.blob!.arrayBuffer());
  expect(Object.keys(zip.files)).toEqual(expect.arrayContaining(["Beta/registro-iva-vendite-2026-11-01_2026-11-30.xlsx", "Riepilogo.csv", "Esito.csv"]));
  expect(Object.keys(zip.files).some((n) => n.startsWith("Alfa"))).toBe(false);
  const riepilogo = await zip.file("Riepilogo.csv")!.async("string");
  expect(riepilogo).toContain("Beta;1;100;22");
  // Il cliente non letto resta senza numeri, non a zero.
  expect(riepilogo).toContain("Alfa;;;");
});

it("le bozze non entrano nel registro e un importo che manca non diventa zero", async () => {
  f.vendite.mockResolvedValue([fattura({ id: "b", stato: "bozza" }), fattura({ riepilogo_iva: null, imponibile_totale: null, iva_totale: null })]);
  const r = await esportaClienti({ ...base, clienti: [due[0]], cosa: new Set(["vendite"]) });
  const foglio = f.xlsx.mock.calls[0][0].sheets[0];
  expect(foglio.rows).toHaveLength(1);
  expect(foglio.rows[0]).toMatchObject({ imponibile: null, imposta: null });
  expect(foglio.rows[0].verifica).toContain("Riepilogo IVA assente");
  expect(r.esiti[0]).toMatchObject({ stato: "avviso" });
});

it("con la delega di sola lettura i protocolli non restano in bianco in silenzio", async () => {
  f.puoLeggere = false;
  const r = await esportaClienti({ ...base, clienti: [due[0]], cosa: new Set(["vendite"]) });
  expect(f.xlsx.mock.calls[0][0].sheets[0].rows[0].protocollo).toContain("Non visibile");
  expect(r.esiti[0].dettaglio).toContain("protocolli non visibili");
});

it("gli XML emessi mancanti sono contati e si prendono solo le fatture del periodo", async () => {
  const doc = (id: string, data_emissione: string) => ({ id, origine: "nativa", numero: id, data_emissione, tipo: "fattura", stato: "consegnata", cliente_snapshot: {}, imponibile_totale: 1, iva_totale: 1, totale_documento: 2, importo_pagato: 0 });
  f.registro.mockResolvedValue([doc("1", "2026-10-31"), doc("2", "2026-11-01"), doc("3", "2026-11-30"), doc("4", "2026-12-01")]);
  f.zipSdi.mockImplementation(async (_d, _c, avanza) => { avanza(2, 1); return new Blob(["z"]); });
  const r = await esportaClienti({ ...base, clienti: [due[0]], cosa: new Set(["emesse_xml"]) });
  expect(f.zipSdi.mock.calls[0][0].map((d: { id: string }) => d.id)).toEqual(["2", "3"]);
  expect(r.esiti[0]).toMatchObject({ stato: "avviso" });
  expect(r.esiti[0].dettaglio).toContain("1 senza originale");
});

it("le ricevute senza file originale sono elencate nello zip", async () => {
  const r0 = { id: "1", data_fattura: "2026-11-02", numero_fattura: "7", cedente_ragione_sociale: "Ferramenta", cedente_piva: "1", xml_raw: "<a/>" };
  f.tabelle.fatture_ricevute = [r0, { ...r0, id: "2", numero_fattura: "8", xml_raw: null }];
  const r = await esportaClienti({ ...base, clienti: [due[0]], cosa: new Set(["ricevute_xml"]) });
  expect(r.esiti[0]).toMatchObject({ stato: "avviso", dettaglio: "1 file, 1 senza originale (elenco in LEGGIMI.txt)" });
  const zip = await JSZip.loadAsync(await r.blob!.arrayBuffer());
  const dentro = await JSZip.loadAsync(await zip.file("Alfa/fatture-ricevute-xml-2026-11-01_2026-11-30.zip")!.async("uint8array"));
  expect(Object.keys(dentro.files)).toEqual(["2026-11-02_1_7.xml", "LEGGIMI.txt"]);
});

it("senza documenti non scarica uno zip vuoto; fermata, si ferma", async () => {
  f.vendite.mockResolvedValue([]);
  expect((await esportaClienti({ ...base, clienti: due, cosa: new Set(["vendite"]) })).blob).toBeNull();
  f.vendite.mockClear();
  await esportaClienti({ ...base, clienti: due, cosa: new Set(["vendite"]), fermato: () => true });
  expect(f.vendite).not.toHaveBeenCalled();
});

it("nomi uguali o con caratteri vietati hanno cartelle distinte e valide", () => {
  expect([...cartelle([{ id: "1", nome: "Edil/Nord" }, { id: "2", nome: "EDIL Nord" }]).values()]).toEqual(["Edil Nord", "EDIL Nord (2)"]);
  expect(nomeSicuro("../..")).toBe("Cliente");
});
