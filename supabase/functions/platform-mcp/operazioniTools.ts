import { COMMESSA_DIRETTA } from "./commessaDiretta.ts";
import { REVISIONI_CANTIERE_MCP } from "./revisioniCantiere.ts";
import { TURNI_MCP } from "./turni.ts";
import { MATRICOLE_MCP } from "./matricole.ts";
import { LOGISTICA_MCP } from "./logistica.ts";
import { ACQUISTI_MCP, quoteDocumentoAcq, residuoDocumentoAcq } from "./acquisti.ts";
import { clienteUtente } from "./aziendaTools.ts";
import { type KeyCtx, str, type ToolDef, ToolError } from "./lib.ts";

const idOp = { type: "string", format: "uuid" };
const versioneOp = {
  type: "string",
  format: "date-time",
  pattern: "(Z|[+-][0-9]{2}:[0-9]{2})$",
};
const schemaOp = (properties: Record<string, unknown>) => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});

function aziendaPersonale(ctx: KeyCtx) {
  if (!ctx.company_id || !ctx.tokenUtente || ctx.ambito !== "azienda") {
    throw new ToolError("Serve un collegamento personale aziendale.");
  }
  return { db: clienteUtente(ctx), cid: ctx.company_id };
}

async function leggiGara(ctx: KeyCtx, id: unknown) {
  if (!ctx.attore?.gare) throw new ToolError("Gare e appalti non abilitato.");
  const { db, cid } = aziendaPersonale(ctx);
  const gara = await db.from("gare_tenders").select(
    "id,title,authority,official_id,official_url,deadline_date,deadline_time,timezone,kind",
  )
    .eq("company_id", cid).eq("id", id).maybeSingle();
  if (gara.error || !gara.data) throw new ToolError("Gara non disponibile.");
  const [lotti, pratica] = await Promise.all([
    db.from("gare_lots").select("id,code,title").eq("company_id", cid).eq(
      "tender_id",
      id,
    ).order("code").limit(101),
    db.from("gare_participations").select(
      "id,stage,decision,responsible,revision",
    ).eq("company_id", cid).eq("tender_id", id).maybeSingle(),
  ]);
  if (lotti.error || pratica.error) {
    throw new ToolError("Impossibile verificare lotti e pratica.");
  }
  return { db, cid, gara: gara.data, lotti: lotti.data, pratica: pratica.data };
}

export const OPERAZIONI_TOOLS: ToolDef[] = [
  ...COMMESSA_DIRETTA,
  ...REVISIONI_CANTIERE_MCP,
  ...LOGISTICA_MCP,
  ...MATRICOLE_MCP,
  ...TURNI_MCP,
  ...ACQUISTI_MCP,
  {
    name: "conto_economico_commessa",
    scope: "orders:read",
    description: "Legge ricavi, costi e margine dal gestionale (margine = contratto e lavori extra meno costi registrati finora, non il guadagno maturato). Simula solo costi aggiuntivi netti in centesimi di euro ancora esclusi dal consuntivo. Nessuna registrazione contabile.",
    inputSchema: {
      ...schemaOp({
        commessa_id: idOp,
        extra_materiali_centesimi: { type: "integer", minimum: 0, maximum: 100000000000 },
        extra_manodopera_centesimi: { type: "integer", minimum: 0, maximum: 100000000000 },
      }),
      required: ["commessa_id"],
    },
    handler: async (_, ctx, a) => {
      const { db, cid } = aziendaPersonale(ctx);
      const { data, error } = await db.rpc("economia_commesse", { p_ids: [a.commessa_id] })
        .eq("company_id", cid).eq("id", a.commessa_id)
        .select("id,company_id,preventivo_totale,consuntivo,margine,margine_perc,costo_acquisti,costo_materiali_magazzino,costo_manodopera,costo_diretto,costo_errori,costo_provvigioni,costo_rimborsi_km,movimenti_magazzino_senza_costo,numero_rimborsi_km_da_approvare")
        .maybeSingle();
      if (error || !data || data.company_id !== cid || data.id !== a.commessa_id)
        throw new ToolError("Conto economico non disponibile per questa commessa.");
      const numero = (v: unknown) =>
        (typeof v === "number" || (typeof v === "string" && v.trim())) && Number.isFinite(Number(v)) ? Number(v) : null;
      const ricavi = numero(data.preventivo_totale), costi = numero(data.consuntivo), margine = numero(data.margine);
      const avvisi = [];
      if (ricavi === null || ricavi <= 0) avvisi.push("Ricavi da verificare");
      if (costi === null || costi <= 0) avvisi.push("Costi da verificare");
      if (numero(data.movimenti_magazzino_senza_costo) !== 0) avvisi.push("Valorizzazione magazzino da verificare");
      if (numero(data.numero_rimborsi_km_da_approvare) !== 0) avvisi.push("Rimborsi da verificare");
      if (margine === null) avvisi.push("Margine non disponibile");
      else if (margine < 0) avvisi.push("Commessa in perdita");
      const extra = Number(a.extra_materiali_centesimi ?? 0) + Number(a.extra_manodopera_centesimi ?? 0);
      const simulato = margine === null ? NaN : Math.round(margine * 100) - extra;
      return {
        commessa_id: data.id, ricavi_euro: ricavi, consuntivo_euro: costi, margine_euro: margine,
        margine_percentuale: numero(data.margine_perc), base_margine: "Contratto e lavori extra meno costi registrati finora: a lavori in corso non è il guadagno.", avvisi,
        costi_euro: {
          acquisti: numero(data.costo_acquisti), magazzino: numero(data.costo_materiali_magazzino),
          manodopera: numero(data.costo_manodopera), diretti: numero(data.costo_diretto),
          errori: numero(data.costo_errori), provvigioni: numero(data.costo_provvigioni),
          rimborsi: numero(data.costo_rimborsi_km),
        },
        simulazione: extra && Number.isSafeInteger(simulato) && costi !== null && ricavi !== null && ricavi > 0
          ? { extra_centesimi: extra, margine_centesimi: simulato, in_perdita: simulato < 0, provvisoria: avvisi.length > 0 }
          : null,
      };
    },
  },
  {
    name: "pianifica_ricontatto_opportunita",
    description:
      "Crea un promemoria CRM assegnato a te, collegato a opportunità e contatto. Usa id, updated_at e contact.id di lista_opportunita. Conferma titolo e scadenza. Nessun messaggio al cliente.",
    scope: "tasks:write",
    conferma: true,
    inputSchema: schemaOp({
      opportunita_id: idOp,
      contatto_id: idOp,
      aggiornato_il: versioneOp,
      titolo: { type: "string", minLength: 1, maxLength: 160 },
      scadenza: { type: "string", format: "date" },
    }),
    handler: async (_admin, ctx, a) => {
      const { db, cid } = aziendaPersonale(ctx);
      const titolo = str(a.titolo);
      const giorno = String(a.scadenza);
      const date = new Date(giorno + "T00:00:00Z");
      if (
        !titolo || !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 10) !== giorno
      ) {
        throw new ToolError("Controlla titolo e data di scadenza.");
      }
      const { data: opp, error } = await db.from("marketing_opportunities")
        .select("id,contact_id").eq("company_id", cid).eq(
          "id",
          a.opportunita_id,
        )
        .eq("contact_id", a.contatto_id).eq("updated_at", a.aggiornato_il)
        .is("deleted_at", null).maybeSingle();
      if (error || !opp) {
        throw new ToolError(
          "Opportunità non disponibile o cambiata. Ripeti lista_opportunita.",
        );
      }
      const contatto = await db.from("marketing_contacts").select("id").eq(
        "company_id",
        cid,
      )
        .eq("id", opp.contact_id).is("deleted_at", null).maybeSingle();
      if (contatto.error || !contatto.data) {
        throw new ToolError("Contatto non disponibile.");
      }
      const result = await db.from("tasks").insert({
        id: crypto.randomUUID(),
        company_id: cid,
        created_by: ctx.created_by,
        assigned_to: ctx.created_by,
        title: titolo,
        due_date: giorno,
        priority: "normale",
        opportunity_id: opp.id,
        contact_id: opp.contact_id,
      }).select("id,title,due_date,opportunity_id,contact_id").single();
      if (result.error || !result.data) {
        throw new ToolError(
          "Salvataggio non confermato. Verifica le attività del contatto prima di riprovare.",
        );
      }
      return { attivita: result.data, messaggio_inviato: false };
    },
  },
  {
    name: "rapportini_commessa",
    scope: "orders:read",
    description:
      "Leggi i rapportini non annullati di una commessa trovata con cerca_commesse, in ordine di data. Le ore di ogni riga non sono un consuntivo del personale. Segui prossimo_offset fino alla fine.",
    inputSchema: {
      type: "object",
      properties: {
        commessa_id: idOp,
        offset: { type: "integer", minimum: 0 },
      },
      required: ["commessa_id"],
      additionalProperties: false,
    },
    handler: async (_, ctx, a) => {
      const { db, cid } = aziendaPersonale(ctx);
      const offset = Number(a.offset ?? 0);
      const { data, error } = await db.from("campo_rapportini")
        .select(
          "id,data_lavoro,stato,approvato,ore_lavorate,ore_straordinario,descrizione_lavori,lavoro_completato",
        )
        .eq("company_id", cid).eq("order_id", a.commessa_id).is(
          "annullato_at",
          null,
        )
        .order("data_lavoro", { ascending: false }).order("id").range(
          offset,
          offset + 25,
        );
      if (error || !data) throw new ToolError("Rapportini non disponibili.");
      return {
        commessa_id: a.commessa_id,
        rapportini: data.slice(0, 25),
        prossimo_offset: data.length > 25 ? offset + 25 : null,
      };
    },
  },
  {
    name: "dettaglio_ordine_acquisto",
    scope: "orders:read",
    description:
      "Mostra righe, unità e quantità ancora da ricevere. Per un preavviso usa updated_at di ordine e singole righe come versioni. Il residuo considera le consegne effettive.",
    inputSchema: schemaOp({ ordine_id: idOp }),
    handler: async (_, ctx, a) => {
      const { db, cid } = aziendaPersonale(ctx);
      const ordine = await db.from("purchase_orders").select(
        "id,oda_number,status,updated_at,delivery_warehouse_id",
      )
        .eq("company_id", cid).eq("id", a.ordine_id).maybeSingle();
      if (ordine.error || !ordine.data) {
        throw new ToolError("Ordine non disponibile.");
      }
      const righe = await db.from("purchase_order_items").select(
        "id,sku,description,unit_of_measure,quantity,quantity_received,updated_at,ripartito",
      )
        .eq("company_id", cid).eq("purchase_order_id", a.ordine_id).order(
          "sort_order",
        ).order("id").limit(101);
      if (righe.error) throw new ToolError("Righe non disponibili.");
      return {
        ordine: ordine.data,
        righe: righe.data.slice(0, 100).map((r) => ({
          ...r,
          residuo: Math.max(
            0,
            Number((r.quantity - (r.quantity_received ?? 0)).toFixed(6)),
          ),
        })),
        elenco_parziale: righe.data.length > 100,
      };
    },
  },
  {
    name: "verifica_righe_ddt",
    scope: "orders:read",
    description:
      "Confronta righe del DDT con gli ingressi, resi e servizi registrati sulla stessa bolla. Mostra il residuo dell’ordine dopo tutte le consegne. Non cambia le scorte.",
    inputSchema: schemaOp({ ddt_id: idOp }),
    handler: async (_, ctx, a) => {
      const { db, cid } = aziendaPersonale(ctx);
      const bolla = await db.from("ddt_ricezione").select(
        "id,numero_ddt,stato,has_damages",
      )
        .eq("company_id", cid).eq("id", a.ddt_id).maybeSingle();
      if (bolla.error || !bolla.data) {
        throw new ToolError("DDT non disponibile.");
      }
      const [righe, movimenti, quote] = await Promise.all([
        db.from("ddt_righe").select(
          "id,descrizione,quantita,unita_misura,purchase_order_item_id",
        )
          .eq("company_id", cid).eq("ddt_ricezione_id", a.ddt_id).order(
            "posizione",
          ).limit(101),
        db.from("ddt_consegne").select("id,riga_id,tipo,quantita,unita_misura,consegna_origine_id,destinazione,stock_item_id,warehouse_id")
          .eq("company_id", cid).eq("ddt_id", a.ddt_id).limit(501),
        quoteDocumentoAcq(ctx, a.ddt_id),
      ]);
      if (
        righe.error || movimenti.error || righe.data.length > 100 ||
        movimenti.data.length > 500
      ) {
        throw new ToolError(
          "Impossibile verificare tutte le righe. Apri il DDT nel gestionale.",
        );
      }
      const ids = [
        ...new Set(
          righe.data.map((r) => r.purchase_order_item_id).filter(Boolean),
        ),
      ];
      const ordini = ids.length
        ? await db.from("purchase_order_items").select(
          "id,purchase_order_id,unit_of_measure,quantity,quantity_received",
        )
          .eq("company_id", cid).in("id", ids)
        : { data: [], error: null };
      if (ordini.error) throw new ToolError("Righe ordine non verificabili.");
      return {
        ddt: bolla.data,
        righe: righe.data.map((r) => {
          const ordine = ordini.data.find((o) =>
            o.id === r.purchase_order_item_id
          );
          const eventi = movimenti.data.filter((m) => m.riga_id === r.id);
          const unita = str(r.unita_misura)?.toLowerCase();
          const confrontabile = !!unita &&
            eventi.every((m) => str(m.unita_misura)?.toLowerCase() === unita);
          const totale = (tipo: string) =>
            Number(
              eventi.filter((m) => m.tipo === tipo).reduce(
                (s, m) => s + Number(m.quantita),
                0,
              ).toFixed(6),
            );
          const ingressi = totale("ingresso"),
            resi = totale("reso"),
            servizi = totale("servizio");
          const differenza =
            confrontabile && eventi.length && !resi && !servizi &&
              r.quantita != null
              ? Number((r.quantita - ingressi).toFixed(6))
              : null;
          return {
            ...r,
            ordine_id: ordine?.purchase_order_id ?? null,
            residuo_ordine: ordine && unita &&
                str(ordine.unit_of_measure)?.toLowerCase() === unita
              ? Math.max(
                0,
                Number(
                  (ordine.quantity - (ordine.quantity_received ?? 0)).toFixed(
                    6,
                  ),
                ),
              )
              : null,
            movimenti: confrontabile && eventi.length
              ? { ingressi, resi, servizi }
              : null,
            ingressi_magazzino: eventi.filter(m => m.tipo === "ingresso" && m.destinazione === "magazzino")
              .map(m => ({ ingresso_id: m.id, articolo_id: m.stock_item_id, magazzino_id: m.warehouse_id, quantita: m.quantita })),
            gia_documentato: quote.get(r.id) ?? 0,
            residuo_ddt: confrontabile && r.quantita != null
              ? residuoDocumentoAcq(r.quantita, eventi, quote.get(r.id) ?? 0) : null,
            quantita_bolla_meno_ingressi: differenza,
            verifica: !ordine
              ? "abbinamento da verificare"
              : quote.has(r.id)
              ? "consulta il residuo DDT al netto delle ricezioni già documentate"
              : !eventi.length
              ? "nessun movimento visibile"
              : !confrontabile ||
                  str(ordine.unit_of_measure)?.toLowerCase() !== unita
              ? "unità da verificare"
              : resi || servizi
              ? "verificare resi o servizi"
              : differenza == null
              ? "quantità mancante"
              : differenza === 0
              ? "quantità corrispondenti"
              : "scostamento",
          };
        }),
      };
    },
  },
  {
    name: "registra_preavviso_ddt",
    scope: "orders:write",
    conferma: true,
    description:
      "Dopo conferma di numero, data, ordine, magazzino e quantità registra un DDT atteso. Solo ordine con magazzino unico, senza ripartizioni. Nessun movimento di scorte.",
    inputSchema: schemaOp({
      ordine_id: idOp,
      versione: versioneOp,
      numero: { type: "string", minLength: 1, maxLength: 80 },
      data_prevista: { type: "string", format: "date" },
      righe: {
        type: "array",
        minItems: 1,
        maxItems: 100,
        items: schemaOp({
          riga_id: idOp,
          versione: versioneOp,
          quantita: { type: "number", minimum: 0 },
        }),
      },
    }),
    handler: async (_, ctx, a) => {
      const { db, cid } = aziendaPersonale(ctx);
      const righe = a.righe as { riga_id: string; quantita: number }[];
      if (
        !righe.length || righe.length > 100 ||
        righe.some((r) => r.quantita <= 0) ||
        new Set(righe.map((r) => r.riga_id.toLowerCase())).size !== righe.length
      ) {
        throw new ToolError(
          "Indica da 1 a 100 righe distinte con quantità positive.",
        );
      }
      const { data, error } = await db.rpc("mcp_preavviso_ddt", {
        p_company: cid,
        p_ordine: a.ordine_id,
        p_versione: a.versione,
        p_numero: a.numero,
        p_data: a.data_prevista,
        p_righe: righe,
      });
      if (error || typeof data !== "string") {
        throw new ToolError(
          error?.code === "P0001"
            ? error.message
            : "Preavviso non registrato. Verifica ordine e autorizzazioni.",
        );
      }
      return { ddt_id: data, stato: "atteso", movimenti_magazzino: false };
    },
  },
  {
    name: "fascicolo_gara",
    scope: "orders:read",
    description:
      "Consulta lotti, pratica, blocchi, attività aperte, requisiti e documenti richiesti. Verifica sempre le scadenze sulla fonte ufficiale.",
    inputSchema: schemaOp({ gara_id: idOp }),
    handler: async (_, ctx, a) => {
      const { db, cid, gara, lotti, pratica } = await leggiGara(ctx, a.gara_id);
      const base = {
        gara,
        lotti: lotti.slice(0, 100),
        pratica,
        lotti_parziali: lotti.length > 100,
      };
      if (!pratica) return base;
      const leggi = (tabella: string, campi: string) =>
        db.from(tabella).select(campi).eq("company_id", cid).eq(
          "participation_id",
          pratica.id,
        ).limit(51);
      const [attivita, requisiti, documenti, blocchi] = await Promise.all([
        leggi(
          "gare_tasks",
          "id,title,responsible,due_date,due_time,mandatory,lot_id",
        ).eq("completed", false).order("due_date").order("id"),
        leggi(
          "gare_requirements",
          "id,description,mandatory,status,source_page,source_section,lot_id",
        ).order("mandatory", { ascending: false }).order("id"),
        leggi(
          "gare_document_requests",
          "id,title,mandatory,due_date,signature_required,lot_id",
        ).is("fulfilled_by", null).order("due_date").order("id"),
        db.rpc("gare_blockers", { pid: pratica.id }),
      ]);
      if (
        attivita.error || requisiti.error || documenti.error || blocchi.error ||
        !Array.isArray(blocchi.data)
      ) {
        throw new ToolError(
          "Fascicolo incompleto. Verifica in Gare e appalti.",
        );
      }
      return {
        ...base,
        attivita_aperte: attivita.data.slice(0, 50),
        requisiti: requisiti.data.slice(0, 50),
        documenti_mancanti: documenti.data.slice(0, 50),
        blocchi: blocchi.data,
        elenchi_parziali: [attivita, requisiti, documenti].some((r) =>
          r.data.length > 50
        ),
      };
    },
  },
  {
    name: "apri_pratica_gara",
    scope: "orders:write",
    conferma: true,
    description:
      "Avvia la preparazione interna dopo conferma di gara, lotti, responsabile e motivo. Non presenta offerte e non invia nulla all’ente.",
    inputSchema: schemaOp({
      gara_id: idOp,
      lotti: { type: "array", items: idOp, minItems: 1, maxItems: 100 },
      responsabile: { type: "string", minLength: 2, maxLength: 150 },
      motivo: { type: "string", minLength: 1, maxLength: 800 },
    }),
    handler: async (_, ctx, a) => {
      const { db, gara, lotti, pratica } = await leggiGara(ctx, a.gara_id);
      const ids = a.lotti as string[];
      if (pratica || gara.kind === "esito") {
        throw new ToolError("Pratica già aperta o gara non disponibile.");
      }
      if (
        !ids.length || ids.length > 100 || new Set(ids).size !== ids.length ||
        ids.some((id) => !lotti.slice(0, 100).some((l) => l.id === id)) ||
        !str(a.motivo)
      ) {
        throw new ToolError("Controlla lotti e motivo nel fascicolo.");
      }
      const { data, error } = await db.rpc("gare_start_participation", {
        tender: gara.id,
        lot_ids: ids,
        owner_name: str(a.responsabile),
        reason: str(a.motivo),
      });
      if (error || typeof data !== "string") {
        throw new ToolError("Apertura non verificata. Rileggi il fascicolo.");
      }
      return { pratica_id: data, offerta_inviata: false };
    },
  },
  {
    name: "anteprima_post_social",
    scope: "stats:read",
    description:
      "Mostra testo, varianti, hashtag, primo commento, stato e pagine Facebook attive. Usa updated_at come versione. Verifica gli allegati nel gestionale.",
    inputSchema: schemaOp({ post_id: idOp }),
    handler: async (_, ctx, a) => leggiPostPersonale(ctx, a.post_id),
  },
  {
    name: "richiedi_revisione_post",
    scope: "contacts:write",
    conferma: true,
    description:
      "Dopo conferma manda una bozza in revisione interna, con gli avvisi del gestionale. Non programma la pubblicazione.",
    inputSchema: schemaOp({ post_id: idOp, versione: versioneOp }),
    handler: async (_, ctx, a) =>
      cambiaPostPersonale(ctx, a, "draft", {
        status: "review",
        scheduled_at: null,
        approvato_da: null,
        approvato_il: null,
      }),
  },
  {
    name: "programma_post_social",
    scope: "actions:sensitive",
    description:
      "Approva e programma un post testuale Facebook in revisione. Mostra prima testo completo, pagina e ora con fuso, chiedi conferma esplicita. Il calendario pubblicherà automaticamente.",
    inputSchema: schemaOp({
      post_id: idOp,
      versione: versioneOp,
      pagina_id: { type: "string", minLength: 1, maxLength: 100 },
      quando: versioneOp,
    }),
    handler: async (_, ctx, a) => {
      const { post, pagine_facebook, allegati } = await leggiPostPersonale(
        ctx,
        a.post_id,
      );
      if (post.status !== "review" || post.updated_at !== a.versione) {
        throw new ToolError("Rileggi il post in revisione.");
      }
      if (Date.parse(String(a.quando)) < Date.now() + 300000) {
        throw new ToolError(
          "Scegli un orario con fuso almeno cinque minuti nel futuro.",
        );
      }
      if (
        post.content_type !== "post" || allegati ||
        post.platforms?.length !== 1 || post.platforms[0] !== "facebook" ||
        !str(post.platform_texts?.facebook ?? post.text) ||
        !pagine_facebook.some((p) => p.page_id === a.pagina_id) ||
        (post.target_page_ids?.facebook &&
          post.target_page_ids.facebook !== a.pagina_id)
      ) {
        throw new ToolError(
          "Serve un post testuale per la sola pagina Facebook selezionata e attiva. Per altri formati usa il gestionale.",
        );
      }
      return cambiaPostPersonale(ctx, a, "review", {
        status: "scheduled",
        scheduled_at: new Date(String(a.quando)).toISOString(),
        target_page_ids: { facebook: a.pagina_id },
      });
    },
  },
  {
    name: "annulla_programmazione_post",
    scope: "contacts:write",
    conferma: true,
    description:
      "Riporta in bozza un post programmato, prima che inizi la pubblicazione. Non rimuove contenuti pubblicati.",
    inputSchema: schemaOp({ post_id: idOp, versione: versioneOp }),
    handler: async (_, ctx, a) =>
      cambiaPostPersonale(ctx, a, "scheduled", {
        status: "draft",
        scheduled_at: null,
        approvato_da: null,
        approvato_il: null,
      }),
  },
];

async function leggiPostPersonale(ctx: KeyCtx, id: unknown) {
  const { db, cid } = aziendaPersonale(ctx);
  const { data, error } = await db.from("social_posts")
    .select(
      "id,text,platforms,platform_texts,hashtags,first_comment,target_page_ids,status,scheduled_at,updated_at,content_type,media,image_url,media_item_id",
    )
    .eq("company_id", cid).eq("id", id).maybeSingle();
  if (error || !data) throw new ToolError("Post non disponibile.");
  const { media, image_url, media_item_id, ...post } = data;
  const pagine = await db.from("social_accounts").select("page_id,page_name")
    .eq("company_id", cid).eq("platform_id", "facebook").eq("is_active", true);
  if (pagine.error) throw new ToolError("Pagine non verificabili.");
  return {
    post,
    allegati: !!(image_url || media_item_id ||
      (media && (!Array.isArray(media) || media.length))),
    pagine_facebook: pagine.data,
  };
}

async function cambiaPostPersonale(
  ctx: KeyCtx,
  a: Record<string, unknown>,
  stato: string,
  valori: Record<string, unknown>,
) {
  const { db, cid } = aziendaPersonale(ctx);
  if (stato !== "draft") {
    const ok = await db.rpc("puo_approvare_post_social", { p_company_id: cid });
    if (ok.error || ok.data !== true) {
      throw new ToolError("Serve un approvatore del calendario social.");
    }
  }
  let q = db.from("social_posts").update(valori).eq("company_id", cid).eq(
    "id",
    a.post_id,
  )
    .eq("updated_at", a.versione).eq("status", stato).eq("publish_attempts", 0);
  if (stato === "scheduled") q = q.gt("scheduled_at", new Date().toISOString());
  const { data, error } = await q.select(
    "id,status,scheduled_at,updated_at,target_page_ids",
  ).maybeSingle();
  if (error || !data || data.status !== valori.status) {
    throw new ToolError(
      "Modifica non verificata. Rileggi l’anteprima e controlla stato e permessi.",
    );
  }
  return data;
}
