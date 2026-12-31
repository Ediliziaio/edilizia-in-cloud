import { arrotondaDecimale } from "./modelliVendita.mjs";
import { clienteUtente } from "./aziendaTools.ts";
import { type KeyCtx, sha256Hex, type ToolDef, ToolError } from "./lib.ts";
import { canonicalJson } from "./protocol.ts";
import {
  CAMPI_MATERIALE_ODA,
  ivaAcquistoMateriale,
  planMaterial,
  prezzoAcquistoDaDefinire,
  procurementLines,
  unitaMateriale,
  verificaDelMateriale,
} from "./regoleAcquisti.mjs";

export const idAcq = { type: "string", format: "uuid" };
export const revAcq = { type: "string", pattern: "^[a-f0-9]{64}$" };
export const schemaAcq = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const firmaAcq = (ctx: KeyCtx, dati: unknown) =>
  sha256Hex(canonicalJson([ctx.id, ctx.created_by, ctx.company_id, dati]));
export const qAcq = { type: "number", minimum: 0.0001, maximum: 1000000000 };

async function pianoAcquisti(ctx: KeyCtx, commessa: string) {
  const db = clienteUtente(ctx), cid = ctx.company_id!;
  const fonte = await db.rpc("acquisti_materiali_da_ordinare", {
    p_company: cid,
  }).eq("order_id", commessa).order("id").limit(101);
  if (fonte.error || !Array.isArray(fonte.data) || fonte.data.length > 100) {
    throw new ToolError(
      "Elenco materiali non verificabile o oltre 100 articoli. Usa Acquisti.",
    );
  }
  const ids: string[] = [...new Set<string>(fonte.data.map((r) => r.id))]
    .sort();
  if (!ids.length) return [];
  const [articoli, righe, testate] = await Promise.all([
    db.from("order_items").select(CAMPI_MATERIALE_ODA).eq("order_id", commessa)
      .eq("orders.company_id", cid).in("id", ids).order("id"),
    db.from("purchase_order_items").select(
      "id,order_item_id,quantity,quantity_received,unit_of_measure,purchase_orders!inner(id,oda_number,status)",
    ).eq("company_id", cid).eq("purchase_orders.company_id", cid).in(
      "order_item_id",
      ids,
    ).order("id").limit(501),
    db.from("purchase_orders").select(
      "id,supplier_id,status,purchase_order_items(id,order_item_id)",
    ).eq("company_id", cid).eq("order_id", commessa).limit(101),
  ]);
  if (
    articoli.error || righe.error || testate.error ||
    articoli.data.length !== ids.length || righe.data.length > 500 ||
    testate.data.length > 100 ||
    righe.data.some((r) =>
      !r.purchase_orders ||
      ![r.quantity, r.quantity_received ?? 0].every((n) =>
        Number.isFinite(Number(n)) && Number(n) >= 0
      )
    )
  ) {
    throw new ToolError(
      "Copertura incompleta. Verifica gli ordini in Acquisti.",
    );
  }
  // La select condivisa con il gestionale è una stringa generata, non un tipo PostgREST letterale.
  const materiali = articoli.data as unknown as Array<{
    id: string;
    name: string;
    supplier_id: string | null;
    quantity: number;
    origini: unknown;
    purchase_price: number | null;
    posizioni: unknown[] | null;
  }>;
  if (
    materiali.some((r) =>
      !ids.includes(r.id) || !r.name || !Number.isFinite(Number(r.quantity))
    ) || new Set(materiali.map((r) => r.id)).size !== ids.length
  ) {
    throw new ToolError("Righe materiali non verificabili.");
  }
  const fornitori = [
    ...new Set(materiali.map((r) => r.supplier_id).filter(Boolean)),
  ];
  const nomi = fornitori.length
    ? await db.from("suppliers").select("id,name").eq("company_id", cid).in(
      "id",
      fornitori,
    )
    : { data: [], error: null };
  if (nomi.error) throw new ToolError("Fornitori non verificabili.");
  return materiali.map((item) => {
    const piano = planMaterial(item, righe.data);
    const nome = nomi.data.find((f) => f.id === item.supplier_id)?.name;
    const ambiguo = testate.data.some((o) =>
      o.supplier_id === item.supplier_id && o.status !== "annullato" &&
      (!o.purchase_order_items?.length ||
        o.purchase_order_items.some((r: { order_item_id: string | null }) =>
          !r.order_item_id
        ))
    );
    const tecnica = verificaDelMateriale({
      name: item.name,
      origini: Array.isArray(item.origini) ? item.origini : [],
    });
    const motivo = piano.review ||
      (piano.received > piano.issued
        ? "Ricezioni superiori agli ordini emessi"
        : null) ||
      (!nome
        ? "Verifica il fornitore"
        : ambiguo
        ? "Ordine con righe non collegate"
        : tecnica?.stato === "da_verificare"
        ? "Verifica tecnica necessaria"
        : null);
    return {
      item,
      info: {
        materiale_id: item.id,
        nome: item.name,
        fornitore_id: item.supplier_id,
        fornitore: nome ?? null,
        unita: unitaMateriale(item),
        necessari: Number(item.quantity),
        da_scorta: piano.daScorta,
        in_bozza: piano.drafted,
        emessi: piano.issued,
        ricevuti: piano.received + piano.senzaOrdine,
        residuo: piano.remaining,
        ordinabile: piano.canOrder && !motivo &&
          !prezzoAcquistoDaDefinire(item) && item.purchase_price != null,
        costo_unitario: prezzoAcquistoDaDefinire(item)
          ? null
          : item.purchase_price,
        iva: ivaAcquistoMateriale(item),
        posizioni: item.posizioni?.length ?? 0,
        avviso: motivo ||
          (prezzoAcquistoDaDefinire(item) || item.purchase_price == null
            ? "Conferma il prezzo di acquisto nel gestionale"
            : null),
      },
    };
  });
}

function riepilogoAcquisti(piano: Awaited<ReturnType<typeof pianoAcquisti>>) {
  const gruppi = new Map<
    string,
    {
      fornitore_id: string;
      fornitore: string;
      materiali: string[];
      imponibile_centesimi: number;
    }
  >();
  const da_verificare: string[] = [], in_attesa = [], bozze: string[] = [];
  let totale = 0;
  for (const { info: r } of piano) {
    if (
      r.ricevuti > r.emessi || r.avviso?.startsWith("Unità di misura diversa")
    ) {
      da_verificare.push(r.materiale_id);
      continue;
    }
    if (r.emessi > r.ricevuti) {
      in_attesa.push({
        materiale_id: r.materiale_id,
        quantita: Number((r.emessi - r.ricevuti).toFixed(6)),
        unita: r.unita,
      });
    }
    if (r.in_bozza > 0) bozze.push(r.materiale_id);
    if (r.residuo <= 0 && !r.avviso) continue;
    const importo = Math.round(
      arrotondaDecimale(Number(r.costo_unitario) * r.residuo) * 100,
    );
    if (
      !r.ordinabile || !r.fornitore_id || !r.fornitore ||
      r.costo_unitario == null || !Number.isSafeInteger(importo) ||
      importo < 0 || !Number.isSafeInteger(totale + importo)
    ) {
      da_verificare.push(r.materiale_id);
      continue;
    }
    const gruppo = gruppi.get(r.fornitore_id) ??
      {
        fornitore_id: r.fornitore_id,
        fornitore: r.fornitore,
        materiali: [] as string[],
        imponibile_centesimi: 0,
      };
    gruppo.materiali.push(r.materiale_id);
    gruppo.imponibile_centesimi += importo;
    totale += importo;
    gruppi.set(r.fornitore_id, gruppo);
  }
  return {
    da_ordinare: [...gruppi.values()],
    imponibile_ordinabile_centesimi: gruppi.size ? totale : null,
    da_verificare,
    in_attesa,
    bozze,
    limite:
      "Solo fasi validate. Stima netta dei residui ordinabili. Verificare prezzi, bozze e consegne prima di pianificare la posa.",
  };
}

export const ACQUISTI_MCP: ToolDef[] = [
  {
    name: "materiali_validati_acquisti",
    scope: "orders:read",
    description:
      "Elenca i materiali delle fasi validate dal tecnico nelle commesse visibili all'ufficio acquisti. La quantità è il fabbisogno lordo, non il residuo da ordinare. Segui prossimo_offset.",
    inputSchema: {
      type: "object",
      properties: {
        commessa_id: idAcq,
        offset: { type: "integer", minimum: 0, maximum: 1000000 },
      },
      additionalProperties: false,
    },
    handler: async (_, ctx, a) => {
      const offset = Number(a.offset ?? 0);
      // Questa RPC applica can_see_order e restituisce solo i dati della pipeline acquisti.
      const q = clienteUtente(ctx).rpc("acquisti_materiali_da_ordinare", {
        p_company: ctx.company_id,
      });
      if (a.commessa_id) q.eq("order_id", a.commessa_id);
      const { data, error } = await q.order("order_id").order("id").range(
        offset,
        offset + 25,
      );
      if (error || !Array.isArray(data)) {
        throw new ToolError("Elenco materiali non disponibile.");
      }
      return {
        materiali: data.slice(0, 25).map((r) => ({
          commessa_id: r.order_id,
          codice_commessa: r.commessa,
          fase: r.fase,
          materiale_id: r.id,
          nome: r.name,
          unita: r.unita_misura,
          quantita_prevista: r.quantity,
          fornitore_id: r.supplier_id,
        })),
        prossimo_offset: data.length > 25 ? offset + 25 : null,
      };
    },
  },
  {
    name: "fabbisogno_acquisti_commessa",
    scope: "orders:read",
    description:
      "Materiali delle fasi validate dal tecnico. Distingue scorte destinate, bozze, ordini emessi, ricevuti e residui. Raggruppa i residui per fornitore e distingue le consegne attese. Usa la revisione per una bozza per singolo fornitore. Nessun prezzo di vendita.",
    inputSchema: schemaAcq({ commessa_id: idAcq }),
    handler: async (_, ctx, a) => {
      const piano = await pianoAcquisti(ctx, String(a.commessa_id));
      return {
        commessa_id: a.commessa_id,
        revisione: await firmaAcq(ctx, [a.commessa_id, piano]),
        riepilogo: riepilogoAcquisti(piano),
        materiali: piano.map((r) => r.info),
      };
    },
  },
  {
    name: "crea_bozza_ordine_materiali",
    scope: "orders:write",
    conferma: true,
    description:
      "Salva un ordine in bozza senza inviarlo. Mostra prima commessa, fornitore, quantità, unità, costo e IVA da fabbisogno_acquisti_commessa. Non usare prezzi mancanti. Le distinte per posizione si ordinano intere.",
    inputSchema: schemaAcq({
      commessa_id: idAcq,
      fornitore_id: idAcq,
      revisione: revAcq,
      righe: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: schemaAcq({ materiale_id: idAcq, quantita: qAcq }),
      },
    }),
    handler: async (_, ctx, a) => {
      const piano = await pianoAcquisti(ctx, String(a.commessa_id));
      if (
        await firmaAcq(ctx, [a.commessa_id, piano]) !== a.revisione
      ) {
        throw new ToolError(
          "Fabbisogno cambiato. Rileggi quantità e costi e chiedi conferma.",
        );
      }
      const richieste = a.righe as { materiale_id: string; quantita: number }[];
      if (
        new Set(richieste.map((r) => r.materiale_id)).size !== richieste.length
      ) throw new ToolError("Materiale ripetuto.");
      const scelta = richieste.map((r) => {
        const v = piano.find((x) => x.item.id === r.materiale_id);
        if (
          !v?.info.ordinabile || v.info.fornitore_id !== a.fornitore_id ||
          v.info.costo_unitario == null ||
          r.quantita > v.info.residuo ||
          r.quantita !== Number(r.quantita.toFixed(4)) ||
          (v.info.posizioni && r.quantita !== v.info.residuo)
        ) {
          throw new ToolError(
            "Controlla articolo, fornitore, verifica tecnica, costo e quantità residua.",
          );
        }
        return { ...v.item, quantity: r.quantita };
      });
      const righe = procurementLines(scelta);
      const { data, error } = await clienteUtente(ctx).rpc(
        "crea_oda_materiali_atomica",
        {
          p_company_id: ctx.company_id,
          p_order_id: a.commessa_id,
          p_supplier_id: a.fornitore_id,
          p_righe: righe,
        },
      );
      if (error || !data?.poId) {
        throw new ToolError(
          "Creazione non confermata. Controlla Acquisti prima di riprovare.",
        );
      }
      return {
        ordine_id: data.poId,
        commessa_id: a.commessa_id,
        stato: "bozza",
        inviato: false,
        numero_righe: righe.length,
      };
    },
  },
];

const arrivoAcq = { ddt_id: idAcq, riga_id: idAcq, quantita: qAcq };
async function arrivoDdt(
  ctx: KeyCtx,
  a: Record<string, unknown>,
  scrivi: boolean,
) {
  const db = clienteUtente(ctx), cid = ctx.company_id!, q = Number(a.quantita);
  const stop = () =>
    new ToolError(
      "Riga, magazzino o quantità non verificabili. Controlla abbinamento e residui nella scheda DDT.",
    );
  if (q !== Number(q.toFixed(4))) throw stop();
  const [b, r, m] = await Promise.all([
    db.from("ddt_ricezione").select(
      "id,numero_ddt,stato,has_damages,destinazione,warehouse_id,purchase_order_id,supplier_id,order_id,caricata_a_magazzino_at",
    ).eq("company_id", cid).eq("id", a.ddt_id).maybeSingle(),
    db.from("ddt_righe").select(
      "id,descrizione,codice_articolo,quantita,unita_misura,purchase_order_item_id,stock_item_id,movimento_id,arrivo_registrato_il,updated_at",
    ).eq("company_id", cid).eq("ddt_ricezione_id", a.ddt_id).eq("id", a.riga_id)
      .maybeSingle(),
    db.from("ddt_consegne").select(
      "id,tipo,quantita,unita_misura,stock_item_id,warehouse_id,purchase_order_item_id",
    ).eq("company_id", cid).eq("ddt_id", a.ddt_id).eq("riga_id", a.riga_id)
      .order("id").limit(501),
  ]);
  const d = b.data, v = r.data;
  if (
    b.error || r.error || m.error || !v?.purchase_order_item_id ||
    !d?.purchase_order_id || !d.supplier_id || !d.warehouse_id ||
    d.destinazione !== "magazzino" || d.has_damages ||
    d.caricata_a_magazzino_at ||
    !["atteso", "attesa", "parziale", "ricevuto", "registrato"].includes(
      d.stato,
    ) ||
    m.data.length > 500 ||
    (!m.data.length && (v.movimento_id || v.arrivo_registrato_il))
  ) throw stop();
  const [po, line, wh] = await Promise.all([
    db.from("purchase_orders").select(
      "id,oda_number,supplier_id,status,delivery_warehouse_id,order_id,updated_at",
    ).eq("company_id", cid).eq("id", d.purchase_order_id).maybeSingle(),
    db.from("purchase_order_items").select(
      "id,sku,quantity,quantity_received,stock_item_id,unit_of_measure,warehouse_id,ripartito,destinazioni_previste,misura_tipo,updated_at",
    ).eq("company_id", cid).eq("purchase_order_id", d.purchase_order_id).eq(
      "id",
      v.purchase_order_item_id,
    ).maybeSingle(),
    db.from("warehouses").select("id,name").eq("company_id", cid).eq(
      "id",
      d.warehouse_id,
    ).eq("is_active", true).maybeSingle(),
  ]);
  const o = po.data, i = line.data;
  if (
    po.error || line.error || wh.error || !wh.data || !o || !i ||
    o.supplier_id !== d.supplier_id ||
    o.delivery_warehouse_id !== d.warehouse_id ||
    o.order_id !== d.order_id ||
    !["inviato", "confermato", "parziale"].includes(o.status) || i.ripartito ||
    i.destinazioni_previste?.length || i.misura_tipo ||
    (i.warehouse_id && i.warehouse_id !== d.warehouse_id) ||
    (v.stock_item_id && i.stock_item_id &&
      v.stock_item_id !== i.stock_item_id) ||
    (i.sku && v.codice_articolo && i.sku !== v.codice_articolo)
  ) throw stop();
  const stock = i.stock_item_id || v.stock_item_id;
  if (!stock && !i.sku) throw stop();
  const query = db.from("warehouse_stock").select(
    "id,name,internal_code,barcode,unita_misura,tracking_mode,requires_warranty",
  ).eq("company_id", cid).eq("warehouse_id", d.warehouse_id);
  const articolo =
    await (stock ? query.eq("id", stock) : query.eq("internal_code", i.sku))
      .maybeSingle();
  const s = articolo.data;
  const unita = (val: unknown) => String(val ?? "").trim().toLowerCase();
  const u = unita(v.unita_misura);
  if (
    articolo.error || !s || s.tracking_mode !== "fungible" ||
    s.requires_warranty || !u || u !== unita(s.unita_misura) ||
    u !== unita(i.unit_of_measure) ||
    (i.sku && s.internal_code !== i.sku && s.barcode !== i.sku) ||
    m.data.some((e) =>
      e.tipo !== "ingresso" || unita(e.unita_misura) !== u ||
      e.warehouse_id !== d.warehouse_id || e.stock_item_id !== s.id ||
      e.purchase_order_item_id !== i.id || !(Number(e.quantita) > 0)
    )
  ) throw stop();
  const documentato = (await quoteDocumentoAcq(ctx, d.id)).get(v.id) ?? 0;
  const residuo = Number(
    (Number(v.quantita) - documentato -
      m.data.reduce((acc, e) => acc + Number(e.quantita), 0)).toFixed(6),
  );
  const ordine = Number(
    (Number(i.quantity) - Number(i.quantity_received ?? 0)).toFixed(6),
  );
  if (
    !Number.isFinite(residuo) || !Number.isFinite(ordine) || q <= 0 ||
    q > residuo || q > ordine
  ) throw stop();
  const revisione = await firmaAcq(ctx, [
    d,
    v,
    m.data,
    o,
    i,
    s,
    wh.data,
    q,
    documentato,
  ]);
  const info = {
    ddt_id: d.id,
    numero_ddt: d.numero_ddt,
    riga_id: v.id,
    ordine_id: o.id,
    numero_ordine: o.oda_number,
    magazzino: wh.data.name,
    magazzino_id: d.warehouse_id,
    articolo: s.name,
    articolo_id: s.id,
    unita: u,
    quantita: q,
    residuo_ddt_prima: residuo,
    residuo_ordine_prima: ordine,
  };
  if (!scrivi) {
    return {
      ...info,
      revisione,
      avviso:
        "Confermare solo la merce fisicamente arrivata. Il carico modifica scorte e ordine e può generare il costo di commessa.",
    };
  }
  if (!ctx.requestId || a.revisione !== revisione) {
    throw new ToolError(
      "Consegna cambiata. Ripeti l'anteprima e chiedi nuova conferma.",
    );
  }
  const { data, error } = await db.rpc("ddt_conferma_consegna", {
    p_id: ctx.requestId,
    p_ddt: d.id,
    p_righe: [{
      riga_id: v.id,
      quantita: q,
      residuo_atteso: residuo,
      tipo: "ingresso",
      destinazione: "magazzino",
      warehouse_id: d.warehouse_id,
      stock_item_id: s.id,
      order_id: d.order_id,
      crea_articolo: false,
      accetta_eccedenza: false,
      conferma_unita: false,
      arrivo_distinto: false,
    }],
  });
  // Risposta certa del database: niente è stato scritto, e a decidere è una persona.
  if (error?.code === "PT409" && /già caricata/i.test(error.message ?? "")) {
    throw new ToolError(
      "Merce già caricata per un'altra strada: niente è stato registrato. Se è un'altra consegna, confermala dalla pagina della bolla.",
    );
  }
  if (error || data?.righe !== 1) {
    throw new ToolError(
      "Esito non confermato. Verifica gli ingressi del DDT prima di riprovare.",
    );
  }
  return {
    ...info,
    registrata: true,
    gia_registrata: data.gia_registrata === true,
    operazione_id: ctx.requestId,
    verifica: "verifica_righe_ddt",
  };
}
ACQUISTI_MCP.push({
  name: "anteprima_ingresso_ddt",
  scope: "orders:read",
  description:
    "Verifica una quantità anche parziale su una riga di verifica_righe_ddt abbinata a ordine e magazzino, per articolo già censito senza matricole. Nessun movimento.",
  inputSchema: schemaAcq(arrivoAcq),
  handler: (_, ctx, a) => arrivoDdt(ctx, a, false),
}, {
  name: "conferma_ingresso_ddt",
  scope: "orders:write",
  conferma: true,
  description:
    "Registra l'ingresso fisico della sola quantità verificata. Mostra articolo, DDT, magazzino, quantità, residui ed effetti contabili di anteprima_ingresso_ddt e ottieni conferma. Mai per merce soltanto attesa.",
  inputSchema: schemaAcq({ ...arrivoAcq, revisione: revAcq }),
  handler: (_, ctx, a) => arrivoDdt(ctx, a, true),
});

export async function quoteDocumentoAcq(ctx: KeyCtx, id: unknown) {
  const { data, error } = await clienteUtente(ctx).rpc(
    "ddt_ricezioni_documentali_riepilogo",
    { p_ddt: id },
  );
  const stop = () =>
    new ToolError("Quote documentali della bolla non verificabili.");
  if (error || !Array.isArray(data)) throw stop();
  const totale = new Map<string, number>();
  for (const r of data) {
    if (
      !r?.riga_id || totale.has(r.riga_id) || r.quantita == null ||
      !Number.isFinite(Number(r.quantita)) || Number(r.quantita) < 0
    ) throw stop();
    totale.set(r.riga_id, Number(r.quantita));
  }
  return totale;
}

export function residuoDocumentoAcq(
  totale: number,
  eventi: {
    id: string;
    tipo: string;
    quantita: number;
    consegna_origine_id: string | null;
  }[],
  documentato: number,
) {
  const ingressi = new Set(
    eventi.filter((m) => m.tipo === "ingresso").map((m) => m.id),
  );
  const eseguito = eventi.reduce(
    (sum, m) =>
      m.tipo === "reso" && m.consegna_origine_id &&
        ingressi.has(m.consegna_origine_id)
        ? sum
        : sum + Number(m.quantita),
    documentato,
  );
  return Math.max(0, Number((Number(totale) - eseguito).toFixed(6)));
}
