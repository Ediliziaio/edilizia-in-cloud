import {
  codificaPdf,
  leggiFirma,
  scaricaOriginale,
} from "./originaleFirmato.ts";
import { commessaComputoMcp } from "./commessaComputo.ts";
import { clienteUtente, URL_APP } from "./aziendaTools.ts";
import { copiaPdfTemporanea } from "./pdfChat.ts";
import {
  cursoreSchema,
  type KeyCtx,
  pagina,
  sha256Hex,
  type ToolDef,
  ToolError,
} from "./lib.ts";
import { canonicalJson } from "./protocol.ts";
import {
  dettaglioComputoMcp,
  percorsoComputoNativo,
  revisioneComputoMcp,
} from "./modelliVendita.mjs";

type DbComputo = ReturnType<typeof clienteUtente>;
const idBozza = { type: "string", format: "uuid" };
const versioneBozza = { type: "integer", minimum: 1 };
const riferimentoBozza = { bozza_id: idBozza, revisione: versioneBozza };
const percentualeBozza = { type: "number", minimum: 0, maximum: 100 };
const campiRevisione = {
  ...riferimentoBozza,
  sconto_percentuale: percentualeBozza,
  aggiungi: {
    type: "array",
    minItems: 1,
    maxItems: 25,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["nome", "capitolo", "unita", "quantita", "prezzo_unitario"],
      properties: {
        nome: { type: "string", minLength: 1, maxLength: 500 },
        capitolo: { type: "string", minLength: 1, maxLength: 300 },
        unita: { type: "string", minLength: 1, maxLength: 40 },
        quantita: { type: "number", minimum: 0.000001, maximum: 1e9 },
        prezzo_unitario: { type: "number", minimum: 0, maximum: 1e9 },
        iva: percentualeBozza,
      },
    },
  },
  modifiche: {
    type: "array",
    minItems: 1,
    maxItems: 25,
    items: {
      type: "object",
      additionalProperties: false,
      required: ["voce_id"],
      properties: {
        descrizione: { type: "string", minLength: 1, maxLength: 500 },
        voce_id: { type: "string", minLength: 1, maxLength: 80 },
        quantita: { type: "number", minimum: 0.000001, maximum: 1e9 },
        prezzo_unitario: { type: "number", minimum: 0, maximum: 1e9 },
        iva: percentualeBozza,
      },
    },
  },
};

export async function caricaBozzaMcp(
  ctx: KeyCtx,
  args: Record<string, unknown>,
) {
  const db = clienteUtente(ctx);
  const { data, error } = await db.from("computo_preventivo_drafts").select(
    "id,revision,payload,total",
  )
    .eq("company_id", ctx.company_id).eq("id", args.bozza_id).maybeSingle();
  if (error || !data) {
    throw new ToolError("Bozza non disponibile per questo utente.");
  }
  if (args.revisione !== undefined && data.revision !== args.revisione) {
    throw new ToolError(
      "Versione superata. Rileggi la bozza prima di proseguire.",
    );
  }
  return {
    db,
    data,
    ref: {
      bozza_id: data.id,
      revisione: data.revision,
      apri: URL_APP + percorsoComputoNativo(data.id),
    },
  };
}

// Dopo il controllo RLS sulla bozza, verifica anche offerte non visibili allo staff.
async function verificaOffertaComputo(
  admin: DbComputo,
  ctx: KeyCtx,
  id: string,
) {
  const q = await admin.from("quotes").select("id").eq(
    "company_id",
    ctx.company_id,
  )
    .eq("source", "modulo:computo:" + id).maybeSingle();
  if (q.error || q.data) {
    throw new ToolError(
      "Verifica il documento collegato e la firma nell’editor.",
    );
  }
}

function strumentoRevisione(salva: boolean): ToolDef {
  return {
    name: salva
      ? "salva_revisione_preventivo_computo"
      : "anteprima_revisione_preventivo_computo",
    scope: salva ? "quotes:write" : "quotes:read",
    conferma: salva,
    description: salva
      ? "Dopo conferma salva sulla stessa bozza con gli identici parametri e codice dell’anteprima. Conserva la versione precedente nello storico delle voci."
      : "Simula nuove voci libere, descrizioni, quantità, prezzi, IVA delle voci e sconto generale su una bozza senza offerte collegate. Mostra prima, dopo e differenza. Nessuna scrittura.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...campiRevisione,
        ...(salva
          ? { codice: { type: "string", pattern: "^[a-f0-9]{64}$" } }
          : {}),
      },
      required: ["bozza_id", "revisione", ...(salva ? ["codice"] : [])],
    },
    handler: async (admin, ctx, args) => {
      const { db, data, ref } = await caricaBozzaMcp(ctx, args);
      await verificaOffertaComputo(admin, ctx, data.id);
      let proposta;
      try {
        proposta = revisioneComputoMcp(data.payload, args);
      } catch {
        throw new ToolError(
          "Controlla le voci e le quantità. Per bozze incomplete, collegate a piante o con storico pieno usa l’editor.",
        );
      }
      const { payload, confronto } = proposta;
      const { codice, ...parametri } = args;
      const atteso = await sha256Hex(
        canonicalJson({
          azienda: ctx.company_id,
          utente: ctx.created_by,
          parametri,
          confronto,
          origine: data.payload,
        }),
      );
      if (!salva) {
        return { ...ref, ...confronto, codice: atteso, salvata: false };
      }
      if (codice !== atteso) {
        throw new ToolError("Anteprima diversa. Ricalcola e chiedi conferma.");
      }
      const esito = await Promise.resolve(db.rpc("mcp_revisione_computo", {
        p_company_id: ctx.company_id,
        p_id: data.id,
        p_revision: data.revision,
        p_payload: payload,
        p_total: confronto.dopo.totale,
      })).catch(() => null);
      const nuova = await caricaBozzaMcp(ctx, { bozza_id: data.id });
      if (
        nuova.data.revision !== data.revision + 1 || nuova.data.total == null ||
        Number(nuova.data.total) !== confronto.dopo.totale ||
        canonicalJson(nuova.data.payload) !== canonicalJson(payload) ||
        (esito?.data &&
          (esito.data.id !== data.id ||
            esito.data.revision !== nuova.data.revision))
      ) {
        throw new ToolError(
          "Modifica non confermata. Riapri la stessa bozza prima di riprovare.",
        );
      }
      return {
        ...nuova.ref,
        totale: confronto.dopo.totale,
        delta: confronto.delta,
        salvata: true,
      };
    },
  };
}

export const COMPUTO_NATIVO_TOOLS: ToolDef[] = [
  commessaComputoMcp(false),
  commessaComputoMcp(true),
  {
    name: "cerca_preventivi_computo",
    scope: "quotes:read",
    description:
      "Trova bozze native anche create da un altro assistente. Cerca per titolo o cliente e usa il cursore per continuare.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        testo: { type: "string", maxLength: 100 },
        cursore: cursoreSchema,
      },
    },
    handler: async (_, ctx, args) => {
      const pg = pagina(args, 20);
      let q = clienteUtente(ctx).from("computo_preventivo_drafts").select(
        "id,title,client_name,revision,updated_at,items_count",
      )
        .eq("company_id", ctx.company_id);
      if (args.testo) {
        const testo = String(args.testo).replace(/[^\p{L}\p{N} -]/gu, " ")
          .trim();
        if (!testo) throw new ToolError("Indica un titolo o un cliente.");
        q = q.or(
          "title.ilike.%" + testo + "%,client_name.ilike.%" + testo + "%",
        );
      }
      const { data, error } = await q.order("updated_at", { ascending: false })
        .order("id").range(pg.inizio, pg.fine);
      if (error) throw new ToolError("Ricerca delle bozze non disponibile.");
      return pg.estrai(
        (data ?? []).map((r) => ({
          bozza_id: r.id,
          titolo: r.title,
          cliente: r.client_name,
          revisione: r.revision,
          aggiornata: r.updated_at,
          voci: r.items_count,
          apri: URL_APP + percorsoComputoNativo(r.id),
        })),
      );
    },
  },
  {
    name: "leggi_preventivo_computo",
    scope: "quotes:read",
    description:
      "Rileggi totale, storico e voci commerciali del preventivo nativo. Per pagine successive conserva revisione e cursore.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: { ...riferimentoBozza, cursore: cursoreSchema },
      required: ["bozza_id"],
    },
    handler: async (_, ctx, args) => {
      if (args.cursore && !args.revisione) {
        throw new ToolError("Indica la revisione della prima pagina.");
      }
      const { data, ref } = await caricaBozzaMcp(ctx, args);
      try {
        return {
          ...ref,
          ...dettaglioComputoMcp(data.payload, Number(args.cursore ?? 0)),
        };
      } catch {
        throw new ToolError("Bozza non leggibile. Verificala nell’editor.");
      }
    },
  },
  strumentoRevisione(false),
  strumentoRevisione(true),
  {
    name: "pdf_preventivo_computo",
    scope: "quotes:read",
    description:
      "Copia PDF cliente della versione letta. Con solo_firmato recupera solo il contratto firmato originale collegato. Link privato per 15 minuti. Nessun invio. Usa incorpora per client che accettano file.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        ...riferimentoBozza,
        incorpora: { type: "boolean" },
        solo_firmato: { type: "boolean" },
      },
      required: ["bozza_id", "revisione"],
    },
    handler: async (admin, ctx, args) => {
      const { db, data, ref } = await caricaBozzaMcp(ctx, args);
      if (args.solo_firmato === true) {
        const firma = await leggiFirma(db, ctx.company_id!, "computo", data.id);
        if (!firma) {
          throw new ToolError("Contratto firmato digitale non disponibile.");
        }
        const { bytes, ...info } = await scaricaOriginale(
          admin,
          db,
          ctx,
          firma,
        );
        return {
          ...info,
          bozza_id: data.id,
          contratto_id: firma.documento,
          copia: false,
          blob: args.incorpora === true ? codificaPdf(bytes) : undefined,
        };
      }
      await verificaOffertaComputo(admin, ctx, data.id);
      const b = data.payload;
      if (
        b.formatoPdf !== "cliente" || b.allegati?.length || b.piantaOrigine ||
        b.fotoCopertina || b.progettoNelPdf !== "nessuno"
      ) {
        throw new ToolError(
          "Per documenti tecnici, piante e allegati genera il PDF nell’editor.",
        );
      }
      const r = await fetch(
        Deno.env.get("SUPABASE_URL") + "/functions/v1/computo-whatsapp",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " +
              Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
          },
          body: JSON.stringify({
            azione: "pdf_mcp",
            company_id: ctx.company_id,
            per_utente: ctx.created_by,
            id: data.id,
            revisione: data.revision,
          }),
          signal: AbortSignal.timeout(45000),
          redirect: "error",
        },
      );
      if (
        !r.ok ||
        r.headers.get("x-computo-revision") !== String(data.revision) ||
        r.headers.get("content-type") !== "application/pdf"
      ) {
        throw new ToolError("PDF non disponibile per questa versione.");
      }
      const bytes = new Uint8Array(await r.arrayBuffer());
      if (
        bytes.length > 20 * 1024 * 1024 ||
        new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-"
      ) throw new ToolError("PDF non valido o troppo grande.");
      await caricaBozzaMcp(ctx, args);
      await verificaOffertaComputo(admin, ctx, data.id);
      return {
        ...ref,
        copia: true,
        ...await copiaPdfTemporanea(
          admin,
          ctx.company_id!,
          data.id,
          bytes,
          args.incorpora === true,
        ),
      };
    },
  },
];
