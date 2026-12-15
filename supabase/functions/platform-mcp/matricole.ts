import { clienteUtente } from "./aziendaTools.ts";
import { type ToolDef, ToolError } from "./lib.ts";
import { firmaAcq, idAcq, revAcq, schemaAcq } from "./acquisti.ts";
import { matricoleLog, validaSerialiLog } from "./logistica.ts";

export const MATRICOLE_MCP: ToolDef[] = [];

// Raggruppare matricole non modifica né lo stato delle unità né la giacenza.
const campiLottoLog =
  "id,codice_lotto,descrizione,stock_item_id,warehouse_id,quantita,unita_misura,data_scadenza";
const paginaLottoLog = { type: "integer", minimum: 0, maximum: 1000000 };
MATRICOLE_MCP.push({
  name: "lotti_magazzino",
  scope: "warehouse:read",
  description:
    "Elenca i lotti in ordine di scadenza. Filtri facoltativi per codice esatto, articolo e magazzino. La quantità dichiarata non rappresenta la disponibilità.",
  inputSchema: {
    ...schemaAcq({
      codice_lotto: { type: "string", minLength: 1, maxLength: 100 },
      articolo_id: idAcq,
      magazzino_id: idAcq,
      offset: paginaLottoLog,
    }),
    required: [],
  },
  handler: async (_, ctx, a) => {
    const offset = Number(a.offset ?? 0);
    let query = clienteUtente(ctx).from("stock_lotti").select(campiLottoLog).eq(
      "company_id",
      ctx.company_id!,
    );
    if (a.codice_lotto) query = query.eq("codice_lotto", a.codice_lotto);
    if (a.articolo_id) query = query.eq("stock_item_id", a.articolo_id);
    if (a.magazzino_id) query = query.eq("warehouse_id", a.magazzino_id);
    const { data, error } = await query.order("data_scadenza", {
      ascending: true,
      nullsFirst: false,
    }).order("id").range(offset, offset + 50);
    if (error || !data) throw new ToolError("Lotti non disponibili.");
    return {
      lotti: data.slice(0, 50).map((
        {
          id,
          codice_lotto,
          descrizione,
          stock_item_id,
          warehouse_id,
          quantita,
          unita_misura,
          data_scadenza,
        },
      ) => ({
        lotto_id: id,
        codice_lotto,
        descrizione,
        articolo_id: stock_item_id,
        magazzino_id: warehouse_id,
        quantita_dichiarata: quantita,
        unita_misura,
        data_scadenza,
      })),
      prossimo_offset: data.length > 50 ? offset + 50 : null,
    };
  },
}, {
  name: "matricole_lotto",
  scope: "warehouse:read",
  description:
    "Elenca matricole e stato per un lotto, con numero totale delle unità associate. Segui prossimo_offset.",
  inputSchema: {
    ...schemaAcq({ lotto_id: idAcq, offset: paginaLottoLog }),
    required: ["lotto_id"],
  },
  handler: async (_, ctx, a) => {
    const db = clienteUtente(ctx), offset = Number(a.offset ?? 0);
    const lotto = await db.from("stock_lotti").select("id,codice_lotto").eq(
      "company_id",
      ctx.company_id!,
    ).eq("id", a.lotto_id).maybeSingle();
    if (lotto.error || !lotto.data) {
      throw new ToolError("Lotto non disponibile.");
    }
    const { data, error, count } = await db.from("stock_units").select(
      "id,serial_number,status,warehouse_id,stock_item_id",
      { count: "exact" },
    ).eq("company_id", ctx.company_id!).eq("lotto_id", a.lotto_id).order(
      "serial_number",
    ).order("id").range(offset, offset + 49);
    if (error || !data || count == null) {
      throw new ToolError("Matricole del lotto non verificabili.");
    }
    return {
      lotto_id: a.lotto_id,
      codice_lotto: lotto.data.codice_lotto,
      totale_associate: count,
      matricole: data.slice(0, 50).map((
        { id, serial_number, status, warehouse_id, stock_item_id },
      ) => ({ id, serial_number, status, warehouse_id, stock_item_id })),
      prossimo_offset: count > offset + 50 ? offset + 50 : null,
    };
  },
});

function strumentiSerialiLog(
  azione: string,
  nome: string,
  descrizione: string,
  campi: Record<string, unknown>,
): ToolDef[] {
  const anteprima = "anteprima_" + nome;
  return [false, true].map((scrivi): ToolDef => {
    const schema = schemaAcq({
      ...campi,
      matricole: { ...matricoleLog, minItems: 1 },
      ...(scrivi ? { revisione: revAcq } : {}),
    });
    return {
      name: scrivi ? nome : anteprima,
      scope: scrivi ? "warehouse:write" : "warehouse:read",
      ...(scrivi ? { conferma: true } : {}),
      description: descrizione +
        (scrivi
          ? " Mostra " + anteprima +
            " e chiedi conferma esplicita di articolo, magazzino, matricole e documento. Usa gli stessi dati e la revisione."
          : " Solo verifica. Usa esclusivamente numeri reali forniti dall’utente."),
      inputSchema: {
        ...schema,
        required: schema.required.filter((k) => k !== "scadenza"),
      },
      handler: async (_, ctx, a) => {
        const { revisione, ...dati } = a;
        const seriali = validaSerialiLog(dati.matricole);
        const db = clienteUtente(ctx);
        const base = {
          p_company: ctx.company_id!,
          p_azione: azione,
          p_dati: dati,
        };
        const leggi = await db.rpc("magazzino_matricole_documento", {
          ...base,
          p_request: null,
          p_versione: null,
        });
        if (
          leggi.error || !leggi.data?.versione ||
          leggi.data.quantita !== seriali.length
        ) {
          if (leggi.error?.message?.includes("ricezioni senza documento")) {
            throw new ToolError(
              "Verifica prima le ricezioni già caricate con ddt_per_ricezioni_oda.",
            );
          }
          throw new ToolError(
            "Controlla documento, quantità, permessi, articolo e matricole. Per lotti già esistenti verifica le associazioni.",
          );
        }
        const { versione, ...info } = leggi.data;
        const firma = await firmaAcq(ctx, [azione, dati, leggi.data]);
        if (!scrivi) return { ...info, revisione: firma };
        if (!ctx.requestId || firma !== revisione) {
          throw new ToolError(
            "Anteprima cambiata. Ripeti la verifica e chiedi nuova conferma.",
          );
        }
        const { data, error } = await db.rpc("magazzino_matricole_documento", {
          ...base,
          p_request: ctx.requestId,
          p_versione: versione,
        });
        if (
          error || data?.quantita !== seriali.length ||
          (azione === "ricevi_ddt"
            ? (!data.ricezione_id || !data.collegamento_id)
            : !data.lotto_id)
        ) {
          throw new ToolError(
            "Esito non verificato. Controlla la scheda prima di riprovare.",
          );
        }
        return data;
      },
    };
  });
}
MATRICOLE_MCP.push(
  ...strumentiSerialiLog(
    "ricevi_ddt",
    "ricevi_matricole_ddt",
    "Carica le matricole fisicamente arrivate su una riga di verifica_righe_ddt collegata all’ordine e documenta la ricezione nella stessa operazione. Data AAAA-MM-GG. Per merce già caricata usa ddt_per_ricezioni_oda.",
    {
      ddt_id: idAcq,
      riga_id: idAcq,
      data_ricezione: {
        type: "string",
        format: "date",
        pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$",
      },
    },
  ),
  ...strumentiSerialiLog(
    "crea_lotto",
    "crea_lotto_matricole",
    "Crea un lotto per un articolo serializzato già a magazzino, con una unità per matricola indicata. Scadenza facoltativa AAAA-MM-GG. Nessun movimento di scorte.",
    {
      articolo_id: idAcq,
      codice_lotto: { type: "string", minLength: 1, maxLength: 100 },
      scadenza: {
        type: "string",
        format: "date",
        pattern: "^[0-9]{4}-[0-9]{2}-[0-9]{2}$",
      },
    },
  ),
  ...strumentiSerialiLog(
    "assegna_lotto",
    "assegna_matricole_lotto",
    "Associa matricole libere a un lotto esistente dello stesso articolo e magazzino entro la quantità dichiarata. Non sposta unità da altri lotti e non carica merce.",
    { articolo_id: idAcq, lotto_id: idAcq },
  ),
);

MATRICOLE_MCP.push({
  name: "traccia_matricola",
  scope: "warehouse:read",
  description:
    "Ricostruisce i collegamenti documentati per una singola unità da cerca_matricola. Indica lotto, DDT di acquisto, commessa di prenotazione e di consegna quando risultano visibili. Un dato mancante non dimostra l’assenza di movimenti.",
  inputSchema: schemaAcq({ unita_id: idAcq }),
  handler: async (_, ctx, a) => {
    const db = clienteUtente(ctx), cid = ctx.company_id!;
    const { data: u, error } = await db.from("stock_units").select(
      "id,serial_number,status,stock_item_id,warehouse_id,lotto_id,purchase_ddt_ricezione_id,purchase_date,reserved_order_id,delivered_to_order_id,delivered_at,installed_at",
    ).eq("company_id", cid).eq("id", a.unita_id).maybeSingle();
    if (error || !u) throw new ToolError("Unità non disponibile.");
    async function commessa(id: string | null) {
      if (!id) return null;
      const { data, error } = await db.from("orders").select("id,order_code")
        .eq("company_id", cid).eq("id", id).is("deleted_at", null)
        .maybeSingle();
      if (error) throw new ToolError("Commessa non verificabile.");
      return data ? { commessa_id: data.id, codice: data.order_code } : null;
    }
    const [prenotata, consegnata, ddt, lotto] = await Promise.all([
      commessa(u.reserved_order_id),
      commessa(u.delivered_to_order_id),
      u.purchase_ddt_ricezione_id
        ? db.from("ddt_ricezione").select("id,numero_ddt").eq("company_id", cid)
          .eq("id", u.purchase_ddt_ricezione_id).maybeSingle()
        : null,
      u.lotto_id
        ? db.from("stock_lotti").select("id,codice_lotto,data_scadenza").eq(
          "company_id",
          cid,
        ).eq("id", u.lotto_id).maybeSingle()
        : null,
    ]);
    if (ddt?.error || lotto?.error) {
      throw new ToolError("Documenti dell’unità non verificabili.");
    }
    return {
      unita_id: u.id,
      matricola: u.serial_number,
      stato: u.status,
      articolo_id: u.stock_item_id,
      magazzino_id: u.warehouse_id,
      data_acquisto: u.purchase_date,
      ddt: ddt?.data
        ? { ddt_id: ddt.data.id, numero: ddt.data.numero_ddt }
        : null,
      lotto: lotto?.data
        ? {
          lotto_id: lotto.data.id,
          codice: lotto.data.codice_lotto,
          scadenza: lotto.data.data_scadenza,
        }
        : null,
      prenotata,
      consegnata,
      consegnata_il: u.delivered_at,
      installata_il: u.installed_at,
    };
  },
});
