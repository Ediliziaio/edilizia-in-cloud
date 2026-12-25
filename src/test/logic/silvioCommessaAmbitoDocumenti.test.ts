/**
 * Chi può leggere i documenti che Silvio mette in una commessa (24/12/2026).
 *
 * order_attachments.access_scope nasce «riservato»: l'archiviazione dalla chat non lo indicava, e il documento lo
 * vedevano solo gli amministratori, il cliente mai. Qui lo strumento vero, su database e storage finti; i diritti
 * del database li prova src/test/security/ambitoDocumentiServer.test.ts. Nomi inventati.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { DbFinto } from "../helpers/dbFinto";
import { ambitoFonte } from "../../../shared/silvio-commessa/ambitoFonte.ts";
import { TIPI_FONTE } from "../../../shared/silvio-commessa/piano.ts";
import { ambitoAllegatoSilvio } from "../../../supabase/functions/_shared/silvioAmbitoDocumento";
import { SILVIO_TOOLS } from "../../../supabase/functions/_shared/silvioTools";

const AZIENDA = "az-1", COMMESSA = "0a000000-0000-4000-a000-000000000034";
const PERSONE: Record<string, { primaryRole: string; staffPermissions?: Record<string, unknown> | null }> = {
  titolare: { primaryRole: "company_admin" },
  costi: { primaryRole: "company_staff", staffPermissions: { can_view_costs: true, can_view_order_amounts: true } },
  acquisti: { primaryRole: "company_staff", staffPermissions: { can_manage_purchasing: true } },
  importi: { primaryRole: "company_staff", staffPermissions: { can_view_order_amounts: true } },
  commesse: { primaryRole: "company_staff", staffPermissions: { can_edit_orders: true } },
  ignota: { primaryRole: "company_staff", staffPermissions: null },
};

describe("ambitoFonte: il nome, più il tipo riconosciuto leggendo il file", () => {
  it.each([
    ["scan0001.pdf", "contratto", "vendita"],
    ["scan0001.pdf", "preventivo", "vendita"],
    ["scan0001.pdf", "computo", "vendita"],
    ["scan0001.pdf", "offerta", "costi"],
    ["scan0001.pdf", "piantina", "operativo"],
    ["scan0001.pdf", null, "operativo"],
    ["contratto.pdf", undefined, "vendita"],
    ["piano economico.pdf", "contratto", "riservato"],
    ["foto.jpg", "toString", "operativo"],
  ])("%s, tipo %s → %s", (nome, tipo, atteso) => expect(ambitoFonte(nome, tipo)).toBe(atteso));

  it("i tipi con i prezzi sono ancora tipi di fonte", () => {
    for (const tipo of ["contratto", "preventivo", "computo", "offerta"]) expect(TIPI_FONTE as readonly string[]).toContain(tipo);
  });
});

describe("ambitoAllegatoSilvio: i diritti di chi parla", () => {
  const ambito = (chi: string, nome: string, visibileAlCliente = false) => {
    const r = ambitoAllegatoSilvio(PERSONE[chi], { nome, visibileAlCliente });
    return "errore" in r ? "rifiutato" : r.ambito;
  };
  it.each([
    ["titolare", "vendita", "costi", "riservato", "operativo"],
    ["costi", "vendita", "costi", "costi", "operativo"],
    ["acquisti", "operativo", "costi", "costi", "operativo"],
    ["importi", "vendita", "vendita", "rifiutato", "operativo"],
    ["commesse", "operativo", "operativo", "rifiutato", "operativo"],
    ["ignota", "rifiutato", "rifiutato", "rifiutato", "rifiutato"],
  ])("%s: contratto %s, fattura fornitore %s, business plan %s, foto %s", (chi, contratto, fornitore, piano, foto) => {
    expect([ambito(chi, "contratto.pdf"), ambito(chi, "fattura fornitore.pdf"), ambito(chi, "business plan.xlsx"), ambito(chi, "foto.jpg")])
      .toEqual([contratto, fornitore, piano, foto]);
  });
  it("un file che il cliente deve vedere non finisce mai in «costi» o «riservato», che lui non legge", () => {
    for (const nome of ["contratto.pdf", "fattura fornitore.pdf", "business plan.xlsx"]) expect(ambito("titolare", nome, true), nome).toBe("vendita");
    expect(ambito("titolare", "foto.jpg", true)).toBe("operativo");
  });
});

describe("carica_documento_cantiere", () => {
  let db: DbFinto;
  beforeEach(() => { db = new DbFinto({ orders: [{ id: COMMESSA, company_id: AZIENDA, order_code: "GE-0012" }] }); });
  const archivia = (chi: string, nome: string, args: Record<string, unknown> = {}) => {
    db.file.set(`silvio-uploads/az-1/u/${nome}`, { bytes: new Uint8Array([1, 2]), contentType: "application/pdf" });
    return SILVIO_TOOLS.carica_documento_cantiere.executor({ commessa_codice: "GE-0012", ...args }, {
      supabase: db.client as never, companyId: AZIENDA, userId: "u", ...PERSONE[chi],
      attachments: [{ storage_path: `az-1/u/${nome}`, mime_type: "application/pdf", file_name: nome, kind: "document" }],
    }) as Promise<Record<string, unknown>>;
  };
  const copiati = () => [...db.file.keys()].filter((k) => k.startsWith("order-attachments/"));

  it("la riga dice chi la può leggere, e la risposta lo racconta", async () => {
    const r = await archivia("titolare", "contratto.pdf");
    expect(r.error).toBeUndefined();
    expect(db.righe("order_attachments")).toMatchObject([{ order_id: COMMESSA, access_scope: "vendita", visible_to_customer: false, uploaded_by: "u" }]);
    expect(r).toMatchObject({ lo_legge: "chi vede gli importi di vendita", visibile_al_cliente: false });
    expect(String(r.nota)).toContain("In azienda lo legge chi vede gli importi di vendita.");
  });
  it("il file sta sotto orders/<commessa>/: l'altro percorso il database lo rifiuta", async () => {
    await archivia("titolare", "foto.jpg");
    const [riga] = db.righe("order_attachments");
    expect(String(riga.file_url)).toMatch(new RegExp(`^orders/${COMMESSA}/[0-9a-f-]{36}-foto\\.jpg$`));
    expect(copiati()).toEqual([`order-attachments/${riga.file_url}`]);
  });
  it("il tipo detto da Silvio conta quando il nome non dice niente", async () => {
    await archivia("titolare", "scan0001.pdf", { tipo_documento: "fattura fornitore" });
    expect(db.righe("order_attachments")[0].access_scope).toBe("costi");
  });
  it("visibile al cliente: un ambito che il cliente legge", async () => {
    await archivia("titolare", "fattura fornitore.pdf", { visibile_al_cliente: true });
    expect(db.righe("order_attachments")[0]).toMatchObject({ access_scope: "vendita", visible_to_customer: true });
  });
  it("chi non vede i costi, o ha permessi non letti: rifiuto prima di copiare il file", async () => {
    expect(String((await archivia("importi", "business plan.xlsx")).error)).toContain("solo chi vede i costi");
    expect(String((await archivia("ignota", "foto.jpg")).error)).toContain("Non riesco a verificare i tuoi permessi");
    expect(db.righe("order_attachments")).toEqual([]);
    expect(copiati()).toEqual([]);
  });
});
