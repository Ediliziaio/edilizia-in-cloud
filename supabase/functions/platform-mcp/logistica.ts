import { clienteUtente } from "./aziendaTools.ts";
import { type KeyCtx, type ToolDef, ToolError } from "./lib.ts";
import {
  firmaAcq,
  idAcq,
  qAcq,
  quoteDocumentoAcq,
  residuoDocumentoAcq,
  revAcq,
  schemaAcq,
} from "./acquisti.ts";

const serialeLog = { type: "string", minLength: 1, maxLength: 160 };
export const matricoleLog = { type: "array", items: serialeLog, maxItems: 100 };
export function validaSerialiLog(input: unknown) {
  const numeri = input as string[];
  if (
    new Set(numeri.map((n) => n.trim().toUpperCase())).size !== numeri.length ||
    numeri.some((n) => !n.trim() || n !== n.trim())
  ) throw new ToolError("Verifica matricole duplicate o con spazi esterni.");
  return numeri;
}
async function resiLog(ctx: KeyCtx, id: unknown) {
  const db = clienteUtente(ctx);
  const ordine = await db.from("orders").select("id").eq(
    "company_id",
    ctx.company_id!,
  ).eq("id", id).is("deleted_at", null).maybeSingle();
  if (ordine.error || !ordine.data) {
    throw new ToolError("Commessa non disponibile.");
  }
  const { data, error } = await db.rpc("warehouse_return_candidates_v2", {
    p_order_id: id,
  });
  if (error || !Array.isArray(data)) {
    throw new ToolError("Rientri non verificabili.");
  }
  return data.filter((r) =>
    r.verified === true && r.protocolVersion === 2 && r.stockItemId && r.id &&
    ["serialized", "fungible"].includes(r.trackingMode) && !r.blocked &&
    Number(r.avanzano) > 0
  ).map((r) => ({
    candidato_id: r.id,
    articolo_id: r.stockItemId,
    riga_id: r.orderItemId ?? null,
    magazzino_id: r.warehouseId,
    nome: r.nome,
    unita: r.unita,
    usciti: r.usciti,
    posati: r.posati,
    rientrati: r.rientrati,
    residuo: r.avanzano,
    serializzato: r.trackingMode === "serialized",
    matricole: (r.serials ?? []).map((s: { serial_number: string }) =>
      s.serial_number
    ).sort(),
  }));
}
const rigaFattLog = {
  fattura_id: idAcq,
  riga: { type: "string", minLength: 1, maxLength: 32 },
  dopo: {
    ...idAcq,
    description: "Ultimo cursore restituito, omettere per la prima pagina.",
  },
};
async function paginaLog(ctx: KeyCtx, a: Record<string, unknown>) {
  const db = clienteUtente(ctx);
  const f = await db.from("fatture_ricevute").select("id,fornitore_id").eq(
    "company_id",
    ctx.company_id!,
  ).eq("id", a.fattura_id).maybeSingle();
  if (f.error || !f.data) throw new ToolError("Fattura non disponibile.");
  const { data, error } = await db.rpc("fattura_ricezioni_autonome_candidati", {
    p_fattura: a.fattura_id,
    p_riga: a.riga,
    p_dopo: a.dopo ?? null,
  });
  if (
    error || data?.servizio_pronto !== true ||
    data.documento_compatibile !== true || !data.riga ||
    !Array.isArray(data.candidati)
  ) throw new ToolError("Documento o riga non riconciliabile.");
  const fornitore = f.data.fornitore_id;
  const { numero, descrizione, codice, unita, residuo, prezzo_unitario } =
    data.riga;
  const riga = { numero, descrizione, codice, unita, residuo, prezzo_unitario };
  const candidati = await Promise.all(
    (data.candidati as Record<string, unknown>[]).map(async (c) => {
      const {
        ricezione_id,
        receipt_date,
        description,
        sku,
        unit_of_measure,
        oda_number,
        residuo_ricezione,
      } = c;
      const massimo = Math.min(Number(residuo), Number(residuo_ricezione));
      const collegabile = c.compatibile === true && c.puo_collegare === true &&
        c.unita_da_verificare === false && Number.isFinite(massimo) &&
        massimo > 0 && !(Array.isArray(c.quote) && c.quote.some((q) =>
          Number(q.residuo) > 0
        ));
      return {
        ricezione_id,
        receipt_date,
        description,
        sku,
        unit_of_measure,
        oda_number,
        residuo_ricezione,
        quote: (Array.isArray(c.quote) ? c.quote : []).map((
          q: Record<string, unknown>,
        ) => ({
          quota_id: q.quota_id,
          quantita: q.quantita,
          residuo: q.residuo,
          prezzo_unitario: q.prezzo_unitario,
        })),
        collegabile,
        massimo: collegabile ? massimo : 0,
        revisione: await firmaAcq(ctx, [
          a.fattura_id,
          fornitore,
          a.riga,
          riga,
          c,
        ]),
      };
    }),
  );
  return { riga, candidati, dopo: data.altra_pagina ? data.dopo : null };
}
export const LOGISTICA_MCP: ToolDef[] = [
  {
    name: "cerca_matricola",
    scope: "warehouse:read",
    description:
      "Cerca per matricola esatta. Restituisce stato, articolo, magazzino e scadenza della garanzia per ogni corrispondenza.",
    inputSchema: schemaAcq({ matricola: serialeLog }),
    handler: async (_, ctx, a) => {
      const { data, error } = await clienteUtente(ctx).from("stock_units")
        .select(
          "id,stock_item_id,serial_number,status,warehouse_id,warranty_expires_at,lotto_id",
        ).eq("company_id", ctx.company_id!).eq("serial_number", a.matricola)
        .limit(101);
      if (error || !data) throw new ToolError("Matricola non verificabile.");
      return {
        unita: data.slice(0, 100).map((
          {
            id,
            stock_item_id,
            serial_number,
            status,
            warehouse_id,
            lotto_id,
            warranty_expires_at,
          },
        ) => ({
          id,
          stock_item_id,
          serial_number,
          status,
          warehouse_id,
          lotto_id,
          warranty_expires_at,
        })),
        troncato: data.length > 100,
      };
    },
  },
  {
    name: "materiali_restituibili_commessa",
    scope: "warehouse:read",
    description:
      "Elenca gli scarichi tracciati con residuo restituibile al magazzino, al netto di posa e rientri, con le matricole ammesse. Ometti offset alla prima pagina.",
    inputSchema: {
      ...schemaAcq({
        commessa_id: idAcq,
        offset: { type: "integer", minimum: 0 },
      }),
      required: ["commessa_id"],
    },
    handler: async (_, ctx, a) => {
      const righe = await resiLog(ctx, a.commessa_id),
        start = Number(a.offset ?? 0);
      return {
        materiali: await Promise.all(
          righe.slice(start, start + 50).map(async (r) => ({
            ...r,
            revisione: await firmaAcq(ctx, [a.commessa_id, r]),
          })),
        ),
        prossimo_offset: righe.length > start + 50 ? start + 50 : null,
      };
    },
  },
  {
    name: "registra_rientro_commessa",
    scope: "warehouse:write",
    conferma: true,
    description:
      "Dopo materiali_restituibili_commessa mostra articolo, quantità, magazzino, matricole e storno del costo di commessa. Solo dopo conferma del rientro fisico. Matricole vuote per materiale sfuso.",
    inputSchema: schemaAcq({
      commessa_id: idAcq,
      candidato_id: serialeLog,
      quantita: qAcq,
      matricole: matricoleLog,
      revisione: revAcq,
    }),
    handler: async (_, ctx, a) => {
      const r = (await resiLog(ctx, a.commessa_id)).find((x) =>
        x.candidato_id === a.candidato_id
      );
      const q = Number(a.quantita), numeri = validaSerialiLog(a.matricole);
      if (
        !r || a.revisione !== await firmaAcq(ctx, [a.commessa_id, r]) ||
        !(q > 0 && q <= Number(r.residuo))
      ) throw new ToolError("Rileggi il materiale e verifica il residuo.");
      if (
        r.serializzato
          ? (q !== numeri.length ||
            numeri.some((n) => !r.matricole.includes(n)))
          : numeri.length > 0
      ) {
        throw new ToolError(
          "Le matricole devono corrispondere alle unità restituite.",
        );
      }
      const { data, error } = await clienteUtente(ctx).rpc(
        "warehouse_return_material_v2",
        {
          p_order_id: a.commessa_id,
          p_stock_item_id: r.articolo_id,
          p_order_item_id: r.riga_id,
          p_quantity: q,
          p_serial_numbers: numeri,
          p_request_id: ctx.requestId,
          p_expected_returned: r.rientrati,
        },
      );
      if (error || !data || Number(data.quantita) !== q) {
        throw new ToolError(
          "Rientro non verificato. Controlla i movimenti prima di riprovare.",
        );
      }
      return {
        commessa_id: a.commessa_id,
        articolo_id: r.articolo_id,
        quantita: q,
        matricole: numeri,
        residuo: data.avanzano,
      };
    },
  },
  {
    name: "ricezioni_per_fattura",
    scope: "stats:read",
    description:
      "Verifica una linea della fattura ricevuta e le ricezioni autonome da ordine di acquisto. Confronta codice, descrizione, unità e residui. Usa dopo per la pagina successiva.",
    inputSchema: {
      ...schemaAcq(rigaFattLog),
      required: ["fattura_id", "riga"],
    },
    handler: (_, ctx, a) => paginaLog(ctx, a),
  },
  {
    name: "collega_fattura_ricezione",
    scope: "orders:write",
    conferma: true,
    description:
      "Collega una quota di fattura alla ricezione senza nuovo carico né pagamento. Mostra riga, prezzo, ordine, quantità ed effetto sui costi. Richiede conferma esplicita che sia lo stesso articolo. Riusa la pagina di ricezioni_per_fattura.",
    inputSchema: {
      ...schemaAcq({
        ...rigaFattLog,
        ricezione_id: idAcq,
        quantita: qAcq,
        stesso_articolo: { type: "boolean" },
        revisione: revAcq,
      }),
      required: [
        "fattura_id",
        "riga",
        "ricezione_id",
        "quantita",
        "stesso_articolo",
        "revisione",
      ],
    },
    handler: async (_, ctx, a) => {
      if (a.stesso_articolo !== true) {
        throw new ToolError("Conferma l'identità dell'articolo.");
      }
      const c = (await paginaLog(ctx, a)).candidati.find((x) =>
        x.ricezione_id === a.ricezione_id
      );
      const q = Number(a.quantita);
      if (
        !c?.collegabile || a.revisione !== c.revisione ||
        !(q > 0 && q <= c.massimo)
      ) {
        throw new ToolError(
          "Rileggi ricezioni_per_fattura e verifica articolo, unità e residui.",
        );
      }
      const { data, error } = await clienteUtente(ctx).rpc(
        "fattura_collega_ricezione_autonoma",
        {
          p_fattura: a.fattura_id,
          p_riga: a.riga,
          p_ricezione: a.ricezione_id,
          p_quantita: q,
          p_request_id: ctx.requestId,
          p_conferma_identita: true,
        },
      );
      if (error || !data?.collegamento_id) {
        throw new ToolError(
          "Collegamento non verificato. Controlla la fattura prima di riprovare.",
        );
      }
      return {
        fattura_id: a.fattura_id,
        ricezione_id: a.ricezione_id,
        collegamento_id: data.collegamento_id,
        quantita: data.quantita,
        prezzo_unitario: data.prezzo_unitario,
      };
    },
  },
];

const arrivoSerialeLog = {
  ordine_id: idAcq,
  riga_id: idAcq,
  data_ricezione: { type: "string", format: "date" },
  matricole: { ...matricoleLog, minItems: 1 },
};
async function riceviLog(
  ctx: KeyCtx,
  a: Record<string, unknown>,
  scrivi: boolean,
) {
  const db = clienteUtente(ctx),
    cid = ctx.company_id!,
    numeri = validaSerialiLog(a.matricole);
  const errore = () =>
    new ToolError(
      "Verifica ordine, destinazione, data, matricole e quantità. Con un DDT usa Documenti in ingresso.",
    );
  const data = String(a.data_ricezione);
  if (
    !numeri.length || !/^\d{4}-\d{2}-\d{2}$/.test(data) ||
    !Number.isFinite(Date.parse(data)) ||
    new Date(data).toISOString().slice(0, 10) !== data ||
    data > new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" })
  ) throw errore();
  const [po, line, ddt] = await Promise.all([
    db.from("purchase_orders").select(
      "id,oda_number,supplier_id,delivery_warehouse_id,status",
    ).eq("company_id", cid).eq("id", a.ordine_id).maybeSingle(),
    db.from("purchase_order_items").select(
      "id,stock_item_id,quantity,quantity_received,warehouse_id,unit_of_measure,ripartito,destinazioni_previste,misura_tipo,updated_at",
    ).eq("company_id", cid).eq("id", a.riga_id).eq(
      "purchase_order_id",
      a.ordine_id,
    ).maybeSingle(),
    db.from("ddt_righe").select("id").eq("company_id", cid).eq(
      "purchase_order_item_id",
      a.riga_id,
    ).limit(1),
  ]);
  const o = po.data, i = line.data, w = o?.delivery_warehouse_id;
  if (
    po.error || line.error || ddt.error || ddt.data?.length !== 0 || !w ||
    !o.supplier_id ||
    !["inviato", "confermato", "parziale"].includes(o.status) ||
    !i?.stock_item_id || i.ripartito || i.destinazioni_previste?.length ||
    i.misura_tipo || (i.warehouse_id && i.warehouse_id !== w)
  ) throw errore();
  const [stock, wh, existing] = await Promise.all([
    db.from("warehouse_stock").select("id,name,tracking_mode,unita_misura").eq(
      "company_id",
      cid,
    ).eq("warehouse_id", w).eq("id", i.stock_item_id).maybeSingle(),
    db.from("warehouses").select("id,name").eq("company_id", cid).eq("id", w)
      .eq("is_active", true).maybeSingle(),
    db.from("stock_units").select("id").eq("company_id", cid).in(
      "serial_number",
      numeri,
    ).limit(1),
  ]);
  const s = stock.data,
    ricevuti = Number(i.quantity_received ?? 0),
    residuo = Number(i.quantity) - ricevuti;
  if (
    stock.error || wh.error || !wh.data || existing.error ||
    existing.data?.length !== 0 || s?.tracking_mode !== "serialized" ||
    !s.unita_misura ||
    s.unita_misura.trim().toLowerCase() !==
      i.unit_of_measure?.trim().toLowerCase() ||
    !Number.isInteger(residuo) || residuo < numeri.length
  ) throw errore();
  const revisione = await firmaAcq(ctx, [o, i, s, wh.data, numeri, data]);
  const info = {
    ordine_id: o.id,
    numero: o.oda_number,
    articolo_id: s.id,
    articolo: s.name,
    magazzino: wh.data,
    matricole: numeri,
    quantita: numeri.length,
    data_ricezione: data,
    residuo_dopo: residuo - numeri.length,
  };
  if (!scrivi) return { ...info, revisione };
  if (a.senza_ddt !== true || a.revisione !== revisione) throw errore();
  const result = await db.rpc("warehouse_receive_oda_autonoma", {
    p_oda_id: o.id,
    p_warehouse_id: w,
    p_scans: [{
      oda_item_id: i.id,
      stock_item_id: s.id,
      quantity: numeri.length,
      expected_received: ricevuti,
      serial_numbers: numeri,
    }],
    p_received_date: data,
    p_request_id: ctx.requestId,
    p_notes: null,
  });
  if (
    result.error || result.data?.shipped_items !== 1 ||
    result.data.created_units !== numeri.length || result.data.errors?.length
  ) {
    throw new ToolError(
      "Carico non verificato. Controlla le matricole prima di riprovare.",
    );
  }
  return { ...info, ordine_completo: result.data.oda_now_complete };
}
LOGISTICA_MCP.push({
  name: "anteprima_matricole_oda",
  scope: "warehouse:read",
  description:
    "Verifica una riga di ordine di acquisto serializzata, senza DDT, con matricole reali e data di arrivo AAAA-MM-GG. Nessun movimento.",
  inputSchema: schemaAcq(arrivoSerialeLog),
  handler: (_, ctx, a) => riceviLog(ctx, a, false),
}, {
  name: "ricevi_matricole_oda",
  scope: "warehouse:write",
  conferma: true,
  description:
    "Mostra anteprima_matricole_oda e conferma con l’utente arrivo fisico senza DDT, data, articolo, destinazione e numeri letti sulle unità. Crea matricole e carica il magazzino. Mai inventare numeri.",
  inputSchema: schemaAcq({
    ...arrivoSerialeLog,
    senza_ddt: { type: "boolean" },
    revisione: revAcq,
  }),
  handler: (_, ctx, a) => riceviLog(ctx, a, true),
});

const resoLog = {
  ddt_id: idAcq,
  riga_id: idAcq,
  ingresso_id: idAcq,
  quantita: qAcq,
};
async function resoFornitoreLog(
  ctx: KeyCtx,
  a: Record<string, unknown>,
  scrivi: boolean,
) {
  const db = clienteUtente(ctx), cid = ctx.company_id!, q = Number(a.quantita);
  const stop = () =>
    new ToolError(
      "Verifica consegna originale, unità, giacenza e quantità già rese nel DDT.",
    );
  const b = await db.from("ddt_ricezione").select(
    "id,numero_ddt,supplier_id,stato",
  ).eq("company_id", cid).eq("id", a.ddt_id).maybeSingle();
  if (b.error || !b.data?.supplier_id || q <= 0 || q !== Number(q.toFixed(4))) {
    throw stop();
  }
  const [line, m, quote] = await Promise.all([
    db.from("ddt_righe").select("id,quantita,unita_misura,updated_at").eq(
      "company_id",
      cid,
    ).eq("ddt_ricezione_id", a.ddt_id).eq("id", a.riga_id).maybeSingle(),
    db.from("ddt_consegne").select(
      "id,quantita,unita_misura,tipo,consegna_origine_id,destinazione,warehouse_id,order_id,stock_item_id,purchase_order_item_id",
    ).eq("company_id", cid).eq("ddt_id", a.ddt_id).eq("riga_id", a.riga_id)
      .order("id").limit(501),
    quoteDocumentoAcq(ctx, a.ddt_id),
  ]);
  const r = line.data,
    ing = m.data?.find((e) => e.id === a.ingresso_id && e.tipo === "ingresso");
  if (
    line.error || m.error || !r?.unita_misura || !(Number(r.quantita) > 0) ||
    !ing?.stock_item_id || ing.destinazione !== "magazzino" ||
    !ing.warehouse_id || m.data.length > 500 ||
    m.data.some((e) =>
      !(Number(e.quantita) > 0) || e.unita_misura !== r.unita_misura
    )
  ) throw stop();
  const [stock, returns] = await Promise.all([
    db.from("warehouse_stock").select(
      "id,name,quantity,unita_misura,tracking_mode,requires_warranty",
    ).eq("company_id", cid).eq("warehouse_id", ing.warehouse_id).eq(
      "id",
      ing.stock_item_id,
    ).maybeSingle(),
    db.from("ddt_consegne").select("id,quantita,unita_misura").eq(
      "company_id",
      cid,
    ).eq("tipo", "reso").eq("consegna_origine_id", ing.id).order("id").limit(
      501,
    ),
  ]);
  const s = stock.data;
  if (
    stock.error || returns.error || s?.tracking_mode !== "fungible" ||
    s.requires_warranty || s.unita_misura !== r.unita_misura ||
    !(Number(s.quantity) >= q) || returns.data.length > 500 ||
    returns.data.some((e) =>
      !(Number(e.quantita) > 0) || e.unita_misura !== r.unita_misura
    )
  ) throw stop();
  const rimasto = Number(
    (Number(ing.quantita) -
      returns.data.reduce((sum, e) => sum + Number(e.quantita), 0)).toFixed(6),
  );
  if (!(rimasto >= q)) throw stop();
  const residuo = residuoDocumentoAcq(r.quantita, m.data, quote.get(r.id) ?? 0);
  const revisione = await firmaAcq(ctx, [
    b.data,
    r,
    m.data,
    ing.id,
    s,
    returns.data,
    residuo,
    q,
  ]);
  const info = {
    ddt_id: b.data.id,
    numero_ddt: b.data.numero_ddt,
    fornitore_id: b.data.supplier_id,
    ingresso_id: ing.id,
    magazzino_id: ing.warehouse_id,
    articolo: s.name,
    articolo_id: s.id,
    unita: s.unita_misura,
    quantita: q,
    residuo_ddt: residuo,
    ancora_restituibile_prima: rimasto,
  };
  if (!scrivi) return { ...info, revisione };
  if (a.revisione !== revisione || !ctx.requestId) throw stop();
  const { data, error } = await db.rpc("ddt_conferma_consegna", {
    p_id: ctx.requestId,
    p_ddt: b.data.id,
    p_righe: [{
      riga_id: r.id,
      tipo: "reso",
      consegna_origine_id: ing.id,
      quantita: q,
      residuo_atteso: residuo,
      warehouse_id: ing.warehouse_id,
      order_id: ing.order_id,
      destinazione: "magazzino",
      stock_item_id: s.id,
      crea_articolo: false,
      accetta_eccedenza: false,
      conferma_unita: false,
    }],
  });
  if (error || data?.righe !== 1) {
    throw new ToolError(
      "Esito da verificare nei movimenti del DDT prima di riprovare.",
    );
  }
  return { ...info, registrato: true };
}
LOGISTICA_MCP.push({
  name: "anteprima_reso_fornitore",
  scope: "orders:read",
  description:
    "Controlla il reso al fornitore sullo stesso DDT di ingresso, per articoli ordinari a magazzino. Scegli ingresso_id da verifica_righe_ddt.",
  inputSchema: schemaAcq(resoLog),
  handler: (_, ctx, a) => resoFornitoreLog(ctx, a, false),
}, {
  name: "conferma_reso_fornitore",
  scope: "orders:write",
  conferma: true,
  description:
    "Registra l’uscita fisica da magazzino sul DDT originale. Mostra anteprima_reso_fornitore, origine, quantità e impatto su scorte e ordine. Chiedi conferma. Non emette documenti o note di credito.",
  inputSchema: schemaAcq({ ...resoLog, revisione: revAcq }),
  handler: (_, ctx, a) => resoFornitoreLog(ctx, a, true),
});

LOGISTICA_MCP.push({
  name: "righe_fattura_fornitore",
  scope: "stats:read",
  description:
    "Cerca il numero esatto della fattura ricevuta. Se ambiguo usa fattura_id per scegliere. Legge le linee per ricezioni_per_fattura e lo stato di ripartizione dei costi da DDT. Ometti offset alla prima pagina.",
  inputSchema: {
    ...schemaAcq({
      numero: { type: "string", minLength: 1, maxLength: 100 },
      fattura_id: idAcq,
      offset: { type: "integer", minimum: 0 },
    }),
    required: ["numero"],
  },
  handler: async (_, ctx, a) => {
    const db = clienteUtente(ctx);
    const query = db.from("fatture_ricevute").select(
      "id,numero_fattura,cedente_ragione_sociale,data_fattura,stato",
    ).eq("company_id", ctx.company_id!).eq("numero_fattura", a.numero);
    const result = await (a.fattura_id ? query.eq("id", a.fattura_id) : query)
      .order("data_fattura", { ascending: false }).limit(51);
    if (result.error || !result.data) {
      throw new ToolError("Elenco fatture non disponibile.");
    }
    if (result.data.length !== 1) {
      return {
        fatture: result.data.slice(0, 50),
        troncato: result.data.length > 50,
      };
    }
    const f = result.data[0], offset = Number(a.offset ?? 0);
    const [linee, ddt] = await Promise.all([
      db.from("fatture_ricevute").select("righe").eq(
        "company_id",
        ctx.company_id!,
      ).eq("id", f.id).eq("numero_fattura", a.numero).maybeSingle(),
      db.rpc("fattura_ddt_riepilogo", { p_fattura: f.id }),
    ]);
    if (linee.error || !Array.isArray(linee.data?.righe)) {
      throw new ToolError("Righe della fattura non disponibili.");
    }
    const righe = linee.data.righe;
    const stato = ddt.error ? null : ddt.data;
    return {
      fattura: f,
      fattura_id: f.id,
      ripartizione_ddt: stato
        ? {
          allineata: stato.allineata,
          manuale: stato.manuale,
          gestita_altrove: stato.gestita_altrove,
          senza_costo: stato.senza_costo,
        }
        : null,
      righe: righe.slice(offset, offset + 50).map((r, i) => ({
        riga: String(r.numero_linea ?? (offset + i + 1)),
        descrizione: r.descrizione,
        codice: r.codice_articolo,
        quantita: r.quantita,
        unita: r.unita_misura ?? r.unita ?? r.um,
        imponibile: r.imponibile,
      })),
      prossimo_offset: righe.length > offset + 50 ? offset + 50 : null,
    };
  },
});

function calendarioLog(personale: boolean): ToolDef {
  const data = { type: "string", format: "date" };
  return {
    name: personale
      ? "calendario_cantieri_personale"
      : "calendario_cantieri_squadra",
    scope: "appointments:read",
    description: "Consulta fino a 31 giorni di interventi " +
      (personale
        ? "personali assegnati"
        : "della squadra visibili nel calendario aziendale") +
      ". Distingui bozze, giornate pubblicate e modifiche successive. Date AAAA-MM-GG. Nessuna comunicazione agli addetti.",
    inputSchema: schemaAcq({ dal: data, al: data }),
    handler: async (_, ctx, a) => {
      const dal = String(a.dal), al = String(a.al);
      if (
        [dal, al].some((d) =>
          !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) ||
          new Date(d).toISOString().slice(0, 10) !== d
        ) || dal > al || Date.parse(al) - Date.parse(dal) > 30 * 86400000
      ) throw new ToolError("Indica un periodo valido di massimo 31 giorni.");
      const { data, error } = await clienteUtente(ctx).rpc(
        "programmazione_calendario",
        {
          p_company_id: ctx.company_id!,
          p_dal: dal,
          p_al: al,
          p_personale: personale,
        },
      ).setHeader("x-azienda-scheda", ctx.company_id!);
      const giorni = new Set<string>();
      if (
        error || !Array.isArray(data) ||
        data.some((g) =>
          !g || typeof g.giorno !== "string" || g.giorno < dal ||
          g.giorno > al || !Array.isArray(g.interventi) ||
          !Number.isInteger(g.numeroPersone)
        )
      ) throw new ToolError("Calendario non verificabile.");
      let totale = 0;
      return {
        ambito: personale ? "personale" : "squadra",
        giornate: data.map((g) => {
          totale += g.interventi.length;
          if (giorni.has(g.giorno) || totale > 200) {
            throw new ToolError(
              "Riepilogo troppo esteso o incoerente. Riduci il periodo.",
            );
          }
          giorni.add(g.giorno);
          return {
            giorno: g.giorno,
            stato: g.stato,
            completa: g.completa,
            modificata_dopo: g.modificata_dopo,
            numero_persone: g.numeroPersone,
            interventi: g.interventi.map((i: Record<string, unknown>) => ({
              intervento_id: i.id,
              commessa_id: i.orderId,
              tipo: i.tipo,
              titolo: i.titolo,
              inizio: i.inizio,
              fine: i.fine,
              momento: i.momento,
            })),
          };
        }),
      };
    },
  };
}
LOGISTICA_MCP.push(calendarioLog(true), calendarioLog(false));

const quotaLog = {
  ...rigaFattLog,
  ricezione_id: idAcq,
  quota_id: idAcq,
  dopo_nota: idAcq,
  dopo_posizione: { type: "integer", minimum: 1 },
};
const requisitiQuotaLog = ["fattura_id", "riga", "ricezione_id", "quota_id"];
async function quotaAttivaLog(ctx: KeyCtx, a: Record<string, unknown>) {
  const pagina = await paginaLog(ctx, a);
  const c = pagina.candidati.find((c) => c.ricezione_id === a.ricezione_id);
  const quota = c?.quote.find((q) => q.quota_id === a.quota_id);
  if (!c || !quota || !(Number(quota.residuo) > 0)) {
    throw new ToolError("Rileggi le quote attive con ricezioni_per_fattura.");
  }
  return { quota, revisione: c.revisione };
}
async function noteCreditoLog(ctx: KeyCtx, a: Record<string, unknown>) {
  const attiva = await quotaAttivaLog(ctx, a);
  if ((a.dopo_nota == null) !== (a.dopo_posizione == null)) {
    throw new ToolError("Usa insieme i due cursori della pagina delle note.");
  }
  const { data, error } = await clienteUtente(ctx).rpc(
    "fattura_ricezione_note_candidati",
    {
      p_quota: a.quota_id,
      p_dopo_nota: a.dopo_nota ?? null,
      p_dopo_posizione: a.dopo_posizione ?? null,
    },
  );
  if (
    error || data?.unita_da_verificare !== false ||
    !Array.isArray(data.candidati)
  ) throw new ToolError("Unità o note non verificabili.");
  const note = await Promise.all(
    (data.candidati as Record<string, unknown>[]).map(async (n) => {
      const {
        nota_id,
        numero_fattura,
        data_fattura,
        riga,
        descrizione,
        codice,
        unita,
        residuo,
      } = n;
      return {
        nota_id,
        numero_fattura,
        data_fattura,
        riga,
        descrizione,
        codice,
        unita,
        residuo,
        massimo: Math.min(Number(residuo), Number(attiva.quota.residuo)),
        revisione: await firmaAcq(ctx, [
          attiva.revisione,
          attiva.quota.quota_id,
          n,
        ]),
      };
    }),
  );
  return {
    quota: attiva.quota,
    note,
    dopo_nota: data.altra_pagina ? data.dopo_nota : null,
    dopo_posizione: data.altra_pagina ? data.dopo_posizione : null,
  };
}
LOGISTICA_MCP.push({
  name: "note_credito_per_ricezione",
  scope: "stats:read",
  description:
    "Cerca note ricevute per la quota di ricezioni_per_fattura. Verifica fornitore, prezzo, unità e residui. Riusa dopo per le ricezioni e dopo_nota con dopo_posizione per le note.",
  inputSchema: { ...schemaAcq(quotaLog), required: requisitiQuotaLog },
  handler: (_, ctx, a) => noteCreditoLog(ctx, a),
}, {
  name: "rettifica_quota_ricezione",
  scope: "orders:write",
  conferma: true,
  description:
    "Rettifica motivata della quota, senza spostare merce né emettere documenti. Mostra fattura, ricezione, quota, quantità, prezzo e motivo. Per errore usa revisione di ricezioni_per_fattura. Per nota usa revisione di note_credito_per_ricezione e conferma esplicita sullo stesso articolo.",
  inputSchema: {
    ...schemaAcq({
      ...quotaLog,
      causale: { type: "string", enum: ["errore", "nota_credito"] },
      quantita: qAcq,
      motivo: { type: "string", minLength: 3, maxLength: 1000 },
      nota_id: idAcq,
      nota_riga: rigaFattLog.riga,
      stesso_articolo: { type: "boolean" },
      revisione: revAcq,
    }),
    required: [
      ...requisitiQuotaLog,
      "causale",
      "quantita",
      "motivo",
      "revisione",
    ],
  },
  handler: async (_, ctx, a) => {
    const conNota = a.causale === "nota_credito",
      q = Number(a.quantita),
      motivo = String(a.motivo).trim();
    const stop = () =>
      new ToolError(
        "Rileggi la quota, il residuo e l’eventuale nota di credito. Conferma quantità e motivo.",
      );
    if (!ctx.requestId || motivo.length < 3 || q <= 0) throw stop();
    if (conNota) {
      if (!a.nota_id || !a.nota_riga || a.stesso_articolo !== true) {
        throw stop();
      }
      const scelta = (await noteCreditoLog(ctx, a)).note.find((n) =>
        n.nota_id === a.nota_id && n.riga === a.nota_riga
      );
      if (
        !scelta || scelta.revisione !== a.revisione || !(q <= scelta.massimo)
      ) throw stop();
    } else {
      if (
        a.causale !== "errore" || a.nota_id || a.nota_riga || a.dopo_nota ||
        a.dopo_posizione || a.stesso_articolo
      ) throw stop();
      const attiva = await quotaAttivaLog(ctx, a);
      if (
        a.revisione !== attiva.revisione || !(q <= Number(attiva.quota.residuo))
      ) throw stop();
    }
    const { data, error } = await clienteUtente(ctx).rpc(
      "fattura_rettifica_ricezione_autonoma",
      {
        p_quota: a.quota_id,
        p_quantita: q,
        p_motivo: motivo,
        p_nota: a.nota_id ?? null,
        p_nota_riga: a.nota_riga ?? null,
        p_request_id: ctx.requestId,
        p_conferma_identita: conNota,
      },
    );
    if (
      error || !data?.rettifica_id || data.quota_id !== a.quota_id ||
      data.ricezione_id !== a.ricezione_id
    ) {
      throw new ToolError(
        "Rettifica da verificare sulla fattura prima di riprovare.",
      );
    }
    return {
      rettifica_id: data.rettifica_id,
      quota_id: data.quota_id,
      ricezione_id: data.ricezione_id,
      fattura_id: a.fattura_id,
      quantita: data.quantita,
      causale: a.causale,
    };
  },
});

const tardivoLog = {
  ordine_id: idAcq,
  dopo_ricezione: idAcq,
  dopo_riga: idAcq,
};
async function bolleLog(ctx: KeyCtx, a: Record<string, unknown>) {
  const db = clienteUtente(ctx);
  if ((a.dopo_ricezione == null) !== (a.dopo_riga == null)) {
    throw new ToolError("Passa entrambi i cursori della pagina precedente.");
  }
  const ordine = await db.from("purchase_orders").select(
    "id,oda_number,supplier_id",
  ).eq("company_id", ctx.company_id!).eq("id", a.ordine_id).maybeSingle();
  if (ordine.error || !ordine.data) {
    throw new ToolError("Ordine non disponibile.");
  }
  const { data, error } = await db.rpc("ricezione_autonoma_candidati_ddt", {
    p_oda: a.ordine_id,
    p_dopo_ricezione: a.dopo_ricezione ?? null,
    p_dopo_riga: a.dopo_riga ?? null,
  });
  if (error || !Array.isArray(data?.candidati)) {
    throw new ToolError("Ricezioni e DDT non verificabili.");
  }
  const candidati = await Promise.all(
    (data.candidati as Record<string, unknown>[]).map(async (c) => {
      const {
        ricezione_id,
        receipt_date,
        description,
        unit_of_measure,
        ddt_id,
        numero_ddt,
        data_ricezione,
        riga_id,
        descrizione_bolla,
        unita_bolla,
        collegata,
        residuo_ricezione,
        residuo_ddt,
      } = c;
      const max = Math.min(Number(residuo_ricezione), Number(residuo_ddt));
      const collegabile = c.compatibile === true &&
        c.unita_da_verificare === false && c.esclusa === false &&
        Number.isFinite(max) && max > 0;
      return {
        ricezione_id,
        receipt_date,
        description,
        unit_of_measure,
        ddt_id,
        numero_ddt,
        data_ricezione,
        riga_id,
        descrizione_bolla,
        unita_bolla,
        collegata,
        residuo_ricezione,
        residuo_ddt,
        collegabile,
        massimo: collegabile ? max : 0,
        revisione: await firmaAcq(ctx, [ordine.data, c]),
      };
    }),
  );
  return {
    ordine: ordine.data,
    candidati,
    dopo_ricezione: data.altra_pagina ? data.dopo_ricezione : null,
    dopo_riga: data.altra_pagina ? data.dopo_riga : null,
  };
}
LOGISTICA_MCP.push({
  name: "ddt_per_ricezioni_oda",
  scope: "orders:read",
  description:
    "Confronta merce già caricata su ordine senza bolla e DDT arrivati successivamente. Controlla riga, fornitore, unità e quantità. Usa insieme i due cursori per proseguire.",
  inputSchema: { ...schemaAcq(tardivoLog), required: ["ordine_id"] },
  handler: (_, ctx, a) => bolleLog(ctx, a),
}, {
  name: "collega_ddt_ricezione",
  scope: "orders:write",
  conferma: true,
  description:
    "Abbina il DDT arrivato dopo il carico senza caricare di nuovo. Mostra ddt_per_ricezioni_oda e chiedi conferma che la merce sia la stessa. Riusa cursori e revisione.",
  inputSchema: {
    ...schemaAcq({
      ...tardivoLog,
      ddt_id: idAcq,
      riga_id: idAcq,
      ricezione_id: idAcq,
      quantita: qAcq,
      stessa_merce: { type: "boolean" },
      revisione: revAcq,
    }),
    required: [
      "ordine_id",
      "ddt_id",
      "riga_id",
      "ricezione_id",
      "quantita",
      "stessa_merce",
      "revisione",
    ],
  },
  handler: async (_, ctx, a) => {
    if (!ctx.requestId || a.stessa_merce !== true) {
      throw new ToolError("Conferma la corrispondenza della merce.");
    }
    const c = (await bolleLog(ctx, a)).candidati.find((c) =>
      c.ddt_id === a.ddt_id && c.riga_id === a.riga_id &&
      c.ricezione_id === a.ricezione_id
    );
    const q = Number(a.quantita);
    if (
      !c?.collegabile || a.revisione !== c.revisione ||
      !(q > 0 && q <= c.massimo)
    ) {
      throw new ToolError(
        "Verifica di nuovo i residui in ddt_per_ricezioni_oda.",
      );
    }
    const { data, error } = await clienteUtente(ctx).rpc(
      "ricezione_autonoma_collega_ddt",
      {
        p_ddt: a.ddt_id,
        p_ddt_riga: a.riga_id,
        p_ricezione: a.ricezione_id,
        p_quantita: q,
        p_residuo_ddt: Number(c.residuo_ddt),
        p_residuo_ricezione: Number(c.residuo_ricezione),
        p_request_id: ctx.requestId,
      },
    );
    if (error || !data?.collegamento_id) {
      throw new ToolError(
        "Collegamento non verificato. Controlla il DDT prima di riprovare.",
      );
    }
    return {
      collegamento_id: data.collegamento_id,
      ordine_id: a.ordine_id,
      ddt_id: a.ddt_id,
      ricezione_id: a.ricezione_id,
      quantita: data.quantita,
      nuovo_carico: false,
    };
  },
});
