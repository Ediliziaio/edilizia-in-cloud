import { createHmac, webcrypto } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo, denoFinto, type Riga } from "../helpers/edgeFinto";

type Gestore = (req: Request) => Promise<Response> | Response;
const mock = vi.hoisted(() => ({ db: null as unknown as DbMinimo, tick: null as Gestore | null, fetch: vi.fn() }));
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({
  createClient: () => ({ from: (tabella: string) => mock.db.from(tabella) }),
}));
vi.mock("../../../supabase/functions/_shared/withMetricsRapida.ts", () => ({
  serveConMetricheRapida: (_nome: string, handler: Gestore) => { mock.tick = handler; },
}));
vi.mock("../../../supabase/functions/_shared/getPlatformSetting.ts", () => ({
  leggiImpostazionePiattaforma: async () => "token-provider-finto",
}));
vi.mock("../../../supabase/functions/_shared/companyAuth.ts", () => ({ verifyCompanyAccess: async () => {} }));

class DbSdi extends DbMinimo {
  primaScrittura?: (documento: Riga) => void;

  override from(tabella: string) {
    const query = super.from(tabella);
    if (tabella !== "documenti_fiscali") return query;
    const select = query.select.bind(query);
    const or = query.or.bind(query);
    const update = query.update.bind(query);
    const eq = query.eq.bind(query);
    const is = query.is.bind(query);
    const tipoCliente = (colonna: string) => colonna === "cliente_snapshot->>tipo_cliente" ? "tipo_cliente" : colonna;
    query.select = colonne => select(colonne?.replace("tipo_cliente:cliente_snapshot->>tipo_cliente", "tipo_cliente"));
    query.eq = (colonna, valore) => eq(tipoCliente(colonna), valore);
    query.is = (colonna, valore) => is(tipoCliente(colonna), valore);
    // Il mock generale non gestisce le parentesi della lista usata dal tick.
    const notIn = "sdi_stato.is.null,sdi_stato.not.in.";
    query.or = filtro => filtro.startsWith(notIn) ? query.not("sdi_stato", "in", filtro.slice(notIn.length)) : or(filtro);
    query.update = dati => {
      const modifica = this.primaScrittura;
      this.primaScrittura = undefined;
      modifica?.(this.tabelle.documenti_fiscali[0]);
      return update(dati);
    };
    return query;
  }
}

const service = "chiave-service-finta";
const segretoWebhook = "chiave-webhook-finta";
const fattura = (): Riga => ({
  id: "documento", company_id: "azienda", stato: "inviata_sdi", trasmissione: "sdi", deleted_at: null,
  sdi_id_trasmissione: "invio-1", sdi_identificativo: "111", sdi_stato: "AT", tipo_cliente: "B2B",
  importo_pagato: 0, data_emissione: new Date().toISOString().slice(0, 10),
});
let db: DbSdi;
let webhook: Gestore;
const documento = () => db.tabelle.documenti_fiscali[0];
const log = (evento: string) => (db.tabelle.sdi_log ?? []).filter(r => r.evento === evento);
const paga = (d: Riga) => Object.assign(d, { stato: "parzialmente_pagata", importo_pagato: 30 });
const reinvia = (d: Riga) => Object.assign(d, { sdi_id_trasmissione: "invio-2", sdi_identificativo: "222", sdi_stato: "AT" });
const tick = () => mock.tick!(new Request("https://example.test/tick", {
  method: "POST", headers: { Authorization: `Bearer ${service}` },
}));
const notifica = (id: string, tipo = "NS", extra = "") => {
  const body = `<ns:Notifica xmlns:ns="urn:qa"><ns:IdentificativoSdI>${id}</ns:IdentificativoSdI><ns:TipoNotifica>${tipo}</ns:TipoNotifica>${extra}</ns:Notifica>`;
  const firma = createHmac("sha256", segretoWebhook).update(body).digest("hex");
  return webhook(new Request("https://example.test/webhook", {
    method: "POST", body, headers: { "x-webhook-signature": firma },
  }));
};

beforeEach(async () => {
  db = new DbSdi();
  db.tabelle.documenti_fiscali = [fattura()];
  mock.db = db;
  mock.fetch.mockReset();
  const deno = denoFinto({
    SUPABASE_URL: "https://example.test", SUPABASE_SERVICE_ROLE_KEY: service, BILLING_WEBHOOK_SECRET: segretoWebhook,
  });
  vi.stubGlobal("Deno", deno.finto);
  vi.stubGlobal("crypto", webcrypto);
  vi.stubGlobal("fetch", mock.fetch);
  if (!mock.tick) await import("../../../supabase/functions/sdi-stato-tick/index.ts");
  if (!webhook) {
    await import("../../../supabase/functions/sdi-webhook/index.ts");
    webhook = deno.gestore()!;
  }
});
afterEach(() => vi.unstubAllGlobals());

describe("controllo periodico SDI", () => {
  it("salva lo scarto e il suo motivo mantenendo l'incasso registrato mentre risponde il provider", async () => {
    mock.fetch.mockImplementation(async () => {
      paga(documento());
      return Response.json({ data: { details: { sdi_status: "ERROR", sdi_message: "Motivo dello scarto", sdi_id: "333" } } });
    });
    expect(await (await tick()).json()).toMatchObject({ aggiornati: 1, falliti: 0 });
    expect(documento()).toMatchObject({
      stato: "parzialmente_pagata", importo_pagato: 30, sdi_stato: "NS", sdi_identificativo: "111",
      sdi_errori: [{ tipo: "NS", messaggio: "Motivo dello scarto" }],
    });
    expect(log("esito_sdi")).toEqual([expect.objectContaining({ sdi_id: "invio-1", tipo_notifica: "NS" })]);
  });

  it("ignora l'esito della GET ancora in corso quando la fattura passa a un altro invio", async () => {
    mock.fetch.mockImplementation(async () => {
      reinvia(documento());
      return Response.json({ status: "NS", idSdi: "111" });
    });
    expect(await (await tick()).json()).toMatchObject({ aggiornati: 0, falliti: 0 });
    expect(mock.fetch.mock.calls[0][0]).toMatch(/\/invio-1$/);
    expect(documento()).toMatchObject({ sdi_id_trasmissione: "invio-2", sdi_stato: "AT", sdi_identificativo: "222" });
    expect(log("esito_sdi")).toEqual([]);
  });

  it("completa l'identificativo tardivo senza riscrivere l'esito o duplicare la notifica", async () => {
    documento().sdi_identificativo = null;
    mock.fetch.mockResolvedValue(Response.json({ status: "AT", idSdi: "111" }));
    expect(await (await tick()).json()).toMatchObject({ aggiornati: 1, falliti: 0 });
    expect(documento()).toMatchObject({ sdi_stato: "AT", sdi_identificativo: "111" });
    expect(log("esito_sdi")).toEqual([]);
  });
});

describe("notifica SDI firmata", () => {
  it("applica consegna e data alla trasmissione individuata dall'ID del provider", async () => {
    expect((await notifica("invio-1", "RC")).status).toBe(200);
    expect(documento()).toMatchObject({ stato: "consegnata", sdi_stato: "RC", sdi_data_consegna: expect.any(String) });
  });

  it("ricalcola lo stato dopo un incasso concorrente e conserva lo scarto", async () => {
    db.primaScrittura = paga;
    expect((await notifica("111", "NS", "<ns:Errore>Motivo</ns:Errore>")).status).toBe(200);
    expect(documento()).toMatchObject({
      stato: "parzialmente_pagata", importo_pagato: 30, sdi_stato: "NS",
      sdi_errori: [{ tipo: "NS", messaggio: "Motivo" }],
    });
    expect(log("notifica_sdi")[0]).toMatchObject({ sdi_id: "111", messaggio: "Notifica NS" });
  });

  it.each(["111", "invio-1"])("non applica lo stesso esito a un reinvio concorrente, cercando per %s", async id => {
    db.primaScrittura = reinvia;
    expect((await notifica(id)).status).toBe(200);
    expect(documento()).toMatchObject({
      stato: "inviata_sdi", sdi_id_trasmissione: "invio-2", sdi_stato: "AT", sdi_identificativo: "222",
    });
    expect(log("notifica_sdi")[0]).toMatchObject({ sdi_id: id, messaggio: "Notifica NS" });
  });

  it("lascia stare la vecchia trasmissione durante il nuovo invio", async () => {
    db.primaScrittura = d => { d.stato = "in_invio"; };
    expect((await notifica("111")).status).toBe(200);
    expect(documento()).toMatchObject({ stato: "in_invio", sdi_stato: "AT" });
  });

  it("non trasforma un ID estraneo o malformato nell'identificativo di un'altra fattura", async () => {
    expect((await notifica("11!1")).status).toBe(200);
    expect(documento()).toMatchObject({ stato: "inviata_sdi", sdi_stato: "AT" });
    expect(log("webhook_unknown")).toHaveLength(1);
  });

  it("riconosce l'esito della Pubblica Amministrazione anche se la consegna viene registrata durante la notifica", async () => {
    documento().tipo_cliente = "PA";
    db.primaScrittura = d => Object.assign(d, { sdi_stato: "RC", stato: "consegnata" });
    expect((await notifica("111", "NE", "<ns:Esito>EC02</ns:Esito>")).status).toBe(200);
    expect(documento()).toMatchObject({ stato: "rifiutata", sdi_stato: "EC02", sdi_notifica_tipo: "NE" });
  });

  it("una notifica in attesa in corso non fa regredire la consegna della Pubblica Amministrazione", async () => {
    documento().tipo_cliente = "PA";
    documento().sdi_stato = null;
    db.primaScrittura = d => Object.assign(d, { sdi_stato: "RC", stato: "consegnata" });
    expect((await notifica("111", "AT")).status).toBe(200);
    expect(documento()).toMatchObject({ stato: "consegnata", sdi_stato: "RC" });
  });
});


it("richiede un retry se due incassi consecutivi impediscono entrambi i CAS dello scarto", async () => {
  db.primaScrittura = d => {
    paga(d);
    db.primaScrittura = secondo => Object.assign(secondo, { stato: "pagata", importo_pagato: 100 });
  };
  expect((await notifica("111", "NS")).status).toBe(500);
  expect(documento()).toMatchObject({ sdi_stato: "AT", stato: "pagata", importo_pagato: 100 });
  expect(log("notifica_sdi")).toHaveLength(0);
  expect((await notifica("111", "NS")).status).toBe(200);
  expect(documento()).toMatchObject({ sdi_stato: "NS", stato: "pagata", importo_pagato: 100 });
  expect(log("notifica_sdi")).toHaveLength(1);
});

it("82 · una seconda consegna della stessa ricevuta firmata conserva documento, data e importi", async () => {
  expect((await notifica("invio-1", "RC")).status).toBe(200);
  const prima = structuredClone(documento());
  expect(prima).toMatchObject({ stato: "consegnata", sdi_stato: "RC", sdi_data_consegna: expect.any(String) });
  expect((await notifica("invio-1", "RC")).status).toBe(200);
  expect(db.tabelle.documenti_fiscali).toEqual([prima]);
  expect(db.tabelle.warehouse_movements ?? []).toHaveLength(0);
  expect(db.tabelle.company_costs ?? []).toHaveLength(0);
  // Ogni ricezione conserva la propria traccia tecnica.
  expect(log("notifica_sdi")).toHaveLength(2);
});
