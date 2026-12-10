import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { webcrypto } from "node:crypto";
import { DbMinimo } from "../helpers/edgeFinto";
import { recuperaInvii, sha256, trovaInvio, type TentativoSdi, type RecuperoDb } from "../../../supabase/functions/_shared/recuperoInvioSdi";

const xml = '<Fattura>originale identico</Fattura>';
let meta: TentativoSdi, db: DbMinimo;
const chiamate = vi.fn();
const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status });
const dettaglio = (id = "p1", extra = {}) => ({ id, direction: "outgoing", fiscal_id: meta.fiscal_id, document_number: meta.numero, issue_date: meta.data, ...extra });
beforeEach(async () => {
  vi.stubGlobal("crypto", webcrypto);
  meta = { schema: 1, provider: "openapi", endpoint: "https://invoice.openapi.com/IT-invoices", xml_sha256: await sha256(xml), payload_sha256: await sha256(xml),
    xml_path: "c1/d1.xml", p7m_path: null, firmato: false, filename: "IT01941970939_ABC.xml", precedente: "emessa", version: 3, fiscal_id: "01941970939", numero: "1/25", data: "2026-12-03" };
  db = new DbMinimo();
  db.tabelle.sdi_log = [{ id: "j1", company_id: "c1", documento_id: "d1", evento: "invio_incerto", errori: meta, created_at: new Date().toISOString(), sdi_verifica_dopo: new Date(Date.now() - 180000).toISOString() }];
  db.tabelle.documenti_fiscali = [{ id: "d1", company_id: "c1", stato: "in_invio", version: 3, importo_pagato: 0 }];
  chiamate.mockReset().mockImplementation(async (url: string, opt: RequestInit) => opt.headers && (opt.headers as Record<string, string>)["Content-Type"] === "application/xml"
    ? new Response(xml) : json({ data: url.includes("?") ? [{ id: "p1" }] : dettaglio() }));
  vi.stubGlobal("fetch", chiamate);
});
afterEach(() => vi.unstubAllGlobals());
const recupera = (id?: string) => recuperaInvii(db as unknown as RecuperoDb, async () => "token-finto", id);
describe("recupero incerti senza reinvio", () => {
  it("recupera un timeout senza ID soltanto con contenuto identico, poi è idempotente", async () => {
    expect(await recupera()).toEqual({ recuperati: 1, incerti: 0 });
    expect(db.tabelle.documenti_fiscali[0]).toMatchObject({ stato: "inviata_sdi", sdi_id_trasmissione: "p1", sdi_stato: "AT", importo_pagato: 0 });
    expect(db.tabelle.sdi_log[0].evento).toBe("invio_recuperato");
    expect(await recupera()).toEqual({ recuperati: 0, incerti: 0 });
    expect(chiamate.mock.calls.every(([, o]) => o.method === "GET")).toBe(true);
  });
  it("l'ID noto evita la ricerca ma non evita la verifica dell'identità e dell'XML", async () => {
    db.tabelle.sdi_log[0].sdi_id = "p1";
    expect((await recupera()).recuperati).toBe(1);
    expect(chiamate).toHaveBeenCalledTimes(2);
  });
  it.each(["contenuto", "azienda", "numero", "direzione", "data", "id"])("non recupera una corrispondenza errata: %s", async campo => {
    chiamate.mockImplementation(async (url: string, o: RequestInit) => {
      if ((o.headers as Record<string, string>)["Content-Type"] === "application/xml") return new Response(campo === "contenuto" ? "ALTRO XML" : xml);
      const diverso = { azienda: { fiscal_id: "azienda-estranea" }, numero: { document_number: "99" }, direzione: { direction: "incoming" }, data: { issue_date: "2025-01-01" }, id: { id: "altro" } }[campo];
      return json({ data: url.includes("?") ? [{ id: "p1" }] : dettaglio("p1", diverso) });
    });
    expect((await recupera()).recuperati).toBe(0);
    expect(db.tabelle.documenti_fiscali[0].stato).toBe("in_invio");
  });
  it("due XML identici con ID differenti sono ambigui e non vengono scelti arbitrariamente", async () => {
    chiamate.mockImplementation(async (url: string, o: RequestInit) => (o.headers as Record<string, string>)["Content-Type"] === "application/xml"
      ? new Response(xml) : json({ data: url.includes("?") ? [{ id: "p1" }, { id: "p2" }] : dettaglio(url.endsWith("p2") ? "p2" : "p1") }));
    expect(await recupera()).toEqual({ recuperati: 0, incerti: 1 });
  });
  it.each([404, 429, 500])("un errore provider %s non sblocca e non reinvia", async status => {
    chiamate.mockResolvedValue(json({}, status));
    expect(await recupera()).toEqual({ recuperati: 0, incerti: 1 });
    expect(db.tabelle.documenti_fiscali[0].stato).toBe("in_invio");
  });
  it("non esegue GET durante il tentativo attivo, su altri documenti o su versioni cambiate", async () => {
    expect(await recupera("altro")).toEqual({ recuperati: 0, incerti: 0 });
    db.tabelle.documenti_fiscali[0].version = 4;
    await recupera(); expect(chiamate).not.toHaveBeenCalled();
  });
  it("aspetta il termine del tentativo attivo e conserva le fatture già pagate", async () => {
    db.tabelle.sdi_log[0].sdi_verifica_dopo = new Date(Date.now() + 120000).toISOString();
    expect(await recupera()).toEqual({ recuperati: 0, incerti: 0 }); expect(chiamate).not.toHaveBeenCalled();
    db.tabelle.sdi_log[0].sdi_verifica_dopo = new Date(Date.now() - 1).toISOString();
    meta.precedente = "pagata"; db.tabelle.documenti_fiscali[0].importo_pagato = 100;
    expect((await recupera()).recuperati).toBe(1);
    expect(db.tabelle.documenti_fiscali[0]).toMatchObject({ stato: "pagata", importo_pagato: 100 });
  });
  it("un controllo non risolto viene rinviato, senza monopolizzare i giri successivi", async () => {
    chiamate.mockResolvedValue(json({ data: [] }));
    expect((await recupera()).incerti).toBe(1);
    const calls = chiamate.mock.calls.length;
    expect(await recupera()).toEqual({ recuperati: 0, incerti: 0 });
    expect(chiamate).toHaveBeenCalledTimes(calls);
  });
  it("non recupera documenti di un'altra azienda né URL non autorizzati", async () => {
    db.tabelle.documenti_fiscali[0].company_id = "c2";
    await recupera(); expect(chiamate).not.toHaveBeenCalled();
    expect(await trovaInvio({ ...meta, endpoint: "https://attaccante.test/IT-invoices" }, "p1", "secret")).toBeNull();
    expect(chiamate).not.toHaveBeenCalled();
  });
  it("il budget limita i candidati, senza scansioni o download illimitati", async () => {
    chiamate.mockResolvedValue(json({ data: [1, 2, 3, 4].map(id => ({ id: String(id) })) }));
    expect((await recupera()).recuperati).toBe(0); expect(chiamate).toHaveBeenCalledTimes(1);
  });
  it("non sovrascrive una modifica arrivata mentre leggeva il provider", async () => {
    chiamate.mockImplementation(async (url: string, o: RequestInit) => {
      if ((o.headers as Record<string, string>)["Content-Type"] === "application/xml") { db.tabelle.documenti_fiscali[0].version = 4; return new Response(xml); }
      return json({ data: url.includes("?") ? [{ id: "p1" }] : dettaglio() });
    });
    expect((await recupera()).recuperati).toBe(0);
    expect(db.tabelle.documenti_fiscali[0].stato).toBe("in_invio");
  });
  it("due recuperi simultanei confermano una sola volta", async () => {
    const esiti = await Promise.all([recupera(), recupera()]);
    expect(esiti.reduce((tot, e) => tot + e.recuperati, 0)).toBe(1);
  });
  it("Aruba: recupera per filename verificando mittente, direzione e file originale", async () => {
    meta = { ...meta, provider: "aruba", endpoint: "https://ws.fatturazioneelettronica.aruba.it/services/invoice/upload" };
    chiamate.mockResolvedValue(json({ docType: "out", sender: { vatCode: meta.fiscal_id }, filename: meta.filename, file: btoa(xml), idSdi: "aruba1" }));
    expect(await trovaInvio(meta, null, "token")).toBe("aruba1");
    expect(chiamate.mock.calls[0][0]).toContain("getByFilename");
  });
});
