import { arrotondaDecimale, calcolaVoce } from "./modelliVendita.mjs";
import { clienteUtente } from "./aziendaTools.ts";
import { firmaAcq, idAcq, qAcq, revAcq, schemaAcq } from "./acquisti.ts";
import { type KeyCtx, type ToolDef, ToolError } from "./lib.ts";

type ArgRev = Record<string, unknown>;
const rapportoRev = { commessa_id: idAcq, rapportino_id: idAcq };
const computoRev = { commessa_id: idAcq, computo_id: idAcq };
const testoRev = (maxLength: number) => ({
  type: "string",
  minLength: 1,
  maxLength,
});
const oreRev = { type: "number", minimum: 0, maximum: 24 };
const datiRapporto = {
  descrizione_lavori: testoRev(4000),
  ore_lavorate: oreRev,
  ore_straordinario: oreRev,
};
const datiRiga = {
  descrizione: testoRev(500),
  quantita: qAcq,
  costo_unitario: { ...qAcq, minimum: 0 },
  vendita_unitaria: { ...qAcq, minimum: 0 },
};
function paginaRev(ids: ArgRev) {
  return {
    ...schemaAcq({
      ...ids,
      offset: { type: "integer", minimum: 0, maximum: 1000000 },
    }),
    required: Object.keys(ids),
  };
}
async function elencoRev(
  query: {
    range(
      from: number,
      to: number,
    ): PromiseLike<{ data: ArgRev[] | null; error: unknown }>;
  },
  a: ArgRev,
) {
  const offset = Number(a.offset ?? 0);
  const { data, error } = await query.range(offset, offset + 25);
  if (error || !data) throw new ToolError("Elenco non disponibile.");
  return {
    righe: data.slice(0, 25),
    prossimo_offset: data.length > 25 ? offset + 25 : null,
  };
}
function stringaRev(v: unknown) {
  if (typeof v !== "string" || !v.trim()) {
    throw new ToolError("Inserisci un testo significativo.");
  }
  return v.trim();
}
async function leggiRapporto(ctx: KeyCtx, a: ArgRev) {
  const { data: r, error } = await clienteUtente(ctx).from("campo_rapportini")
    .select(
      "id,order_id,data_lavoro,stato,approvato,ore_lavorate,ore_straordinario,descrizione_lavori,updated_at,annullato_at,ufficio_employee_id,presenze",
    )
    .eq("company_id", ctx.company_id!).eq("order_id", a.commessa_id).eq(
      "id",
      a.rapportino_id,
    ).maybeSingle();
  if (error || !r || r.annullato_at) {
    throw new ToolError("Rapportino non disponibile per questa commessa.");
  }
  return r;
}
const colonneRigaRev =
  "id,order_id,descrizione,quantita,unita,costo_unitario,vendita_unitaria,updated_at,viaggio";
function righeRev(ctx: KeyCtx, a: ArgRev) {
  return clienteUtente(ctx).from("rapportino_voci_libere").select(
    colonneRigaRev,
  )
    .eq("company_id", ctx.company_id!).eq("order_id", a.commessa_id).eq(
      "rapportino_id",
      a.rapportino_id,
    );
}
function rettificaRev(voce: boolean, scrivi: boolean): ToolDef {
  const nome = voce ? "rettifica_voce_rapportino" : "rettifica_rapportino";
  const campi = voce ? datiRiga : datiRapporto;
  const obbligatori = {
    ...rapportoRev,
    ...(voce ? { voce_id: idAcq } : {}),
    motivo: testoRev(500),
    ...(scrivi ? { revisione: revAcq } : {}),
  };
  return {
    name: scrivi ? nome : "anteprima_" + nome,
    scope: scrivi ? "orders:write" : "orders:read",
    ...(scrivi ? { conferma: true } : {}),
    description:
      (scrivi
        ? "Dopo conferma riusa gli stessi dati e la revisione di anteprima_" +
          nome + ". "
        : "Mostra le differenze prima della conferma. ") +
      (voce
        ? "Corregge una voce libera del rapportino, esclusi i viaggi."
        : "Corregge descrizione e ore del rapportino. Con presenze modifica solo la descrizione.") +
      " Invia solo i campi da cambiare e il motivo.",
    inputSchema: {
      ...schemaAcq({ ...obbligatori, ...campi }),
      required: Object.keys(obbligatori),
    },
    handler: async (_, ctx, a) => {
      const r = await leggiRapporto(ctx, a);
      if (
        !r.updated_at || (r.ufficio_employee_id && r.stato === "rifiutato")
      ) throw new ToolError("Riapri il rapportino nel gestionale.");
      let target: ArgRev = r;
      if (voce) {
        const { data: v, error } = await righeRev(ctx, a).eq("id", a.voce_id)
          .maybeSingle();
        if (error || !v?.updated_at || v.viaggio) {
          throw new ToolError(
            "Voce non disponibile o viaggio da gestire in ufficio.",
          );
        }
        target = v;
      } else if (
        r.presenze?.length &&
        (a.ore_lavorate !== undefined || a.ore_straordinario !== undefined)
      ) {
        throw new ToolError(
          "Le ore dipendono dalle presenze. Correggile nel gestionale.",
        );
      }
      const prima: ArgRev = {}, dopo: ArgRev = {};
      for (const [k, s] of Object.entries(campi)) {
        if (a[k] === undefined) continue;
        const val = s.type === "string" ? stringaRev(a[k]) : a[k];
        if (
          s.type === "number" &&
          (typeof val !== "number" || !Number.isFinite(val) ||
            !("minimum" in s) || val < s.minimum || val > s.maximum)
        ) throw new ToolError("Valore fuori intervallo.");
        if (val !== target[k]) {
          prima[k] = target[k];
          dopo[k] = val;
        }
      }
      if (!Object.keys(dopo).length) {
        throw new ToolError(
          "Nessuna variazione da applicare.",
        );
      }
      const motivo = stringaRev(a.motivo);
      const piano = {
        commessa_id: r.order_id,
        rapportino_id: r.id,
        data: r.data_lavoro,
        ...(voce ? { voce_id: target.id, unita: target.unita } : {}),
        prima,
        dopo,
        motivo,
        stato: r.stato,
        approvato: r.approvato,
        avviso:
          "Il PDF sarà da rigenerare. Può essere necessaria una nuova approvazione.",
      };
      const revisione = await firmaAcq(ctx, [
        nome,
        piano,
        r.updated_at,
        target.updated_at,
      ]);
      if (!scrivi) return { ...piano, revisione };
      if (a.revisione !== revisione) {
        throw new ToolError(
          "Ripeti l’anteprima e chiedi nuova conferma.",
        );
      }
      const { error } = await clienteUtente(ctx).rpc(
        voce ? "rapportino_voce_correggi" : "rapportino_correggi",
        {
          p_id: target.id,
          p_updated_at: target.updated_at,
          p_campi: dopo,
          p_motivo: motivo,
        },
      );
      if (error) {
        throw new ToolError(
          "Rettifica non applicata. Controlla versione, permessi, firme e rendiconti.",
        );
      }
      const attuale = await leggiRapporto(ctx, a).catch(() => null);
      return {
        ...piano,
        rettificato: true,
        stato: attuale?.stato ?? null,
        approvato: attuale?.approvato ?? null,
      };
    },
  };
}
function caricaComputi(ctx: KeyCtx, a: ArgRev) {
  return clienteUtente(ctx).from("computo_uploads").select(
    "id,titolo,stato,extraction_status,updated_at,variante_di,numero_variante,motivo_variante,ripartito,ripartizione_origine_id,totale_dichiarato,totale_calcolato",
  ).eq("company_id", ctx.company_id!).eq("order_id", a.commessa_id);
}
async function leggiComputo(ctx: KeyCtx, a: ArgRev) {
  const { data, error } = await caricaComputi(ctx, a).eq("id", a.computo_id)
    .maybeSingle();
  if (error || !data) {
    throw new ToolError("Computo non disponibile per questa commessa.");
  }
  return data;
}
function varianteRev(scrivi: boolean): ToolDef {
  return {
    name: scrivi ? "crea_variante_computo" : "anteprima_variante_computo",
    scope: scrivi ? "orders:write" : "orders:read",
    ...(scrivi ? { conferma: true } : {}),
    description: scrivi
      ? "Dopo conferma copia il computo contrattuale in una variante in bozza con voci e misure. Riusa i dati di anteprima_variante_computo."
      : "Controlla il computo contrattuale prima di creare una variante in bozza. Mostra titolo e motivo.",
    inputSchema: schemaAcq({
      ...computoRev,
      titolo: testoRev(180),
      motivo: testoRev(500),
      ...(scrivi ? { revisione: revAcq } : {}),
    }),
    handler: async (_, ctx, a) => {
      const origine = await leggiComputo(ctx, a);
      if (origine.stato !== "contrattuale") {
        throw new ToolError(
          "Scegli un computo contrattuale.",
        );
      }
      const { data, error } = await caricaComputi(ctx, a).eq(
        "variante_di",
        origine.id,
      ).in("stato", ["bozza", "verificato"]).limit(1);
      if (error || data?.length) {
        throw new ToolError(
          "Verifica se esiste già una variante aperta.",
        );
      }
      const piano = {
        commessa_id: a.commessa_id,
        origine,
        titolo: stringaRev(a.titolo),
        motivo: stringaRev(a.motivo),
      };
      const revisione = await firmaAcq(ctx, ["variante", piano]);
      if (!scrivi) return { ...piano, revisione };
      if (revisione !== a.revisione) {
        throw new ToolError(
          "Ripeti l’anteprima della variante.",
        );
      }
      const esito = await clienteUtente(ctx).rpc("computo_crea_variante", {
        p_upload_id: origine.id,
        p_titolo: piano.titolo,
        p_motivo: piano.motivo,
      });
      if (esito.error || !esito.data) {
        throw new ToolError(
          "Variante non creata. Verifica permessi e varianti già aperte.",
        );
      }
      return {
        commessa_id: a.commessa_id,
        computo_id: esito.data,
        origine_id: origine.id,
        stato: "bozza",
      };
    },
  };
}
function voceComputoRev(scrivi: boolean): ToolDef {
  const richiesti = {
    ...computoRev,
    operazione: { type: "string", enum: ["aggiungi", "modifica"] },
    descrizione: testoRev(500),
    unita: testoRev(24),
    quantita: { ...qAcq, minimum: 0 },
    prezzo: { type: "number", minimum: 0, maximum: 99999999.9999 },
    motivo: testoRev(500),
    ...(scrivi ? { revisione: revAcq } : {}),
  };
  return {
    name: scrivi ? "salva_voce_computo" : "anteprima_voce_computo",
    scope: scrivi ? "orders:write" : "orders:read",
    ...(scrivi ? { conferma: true } : {}),
    description:
      (scrivi
        ? "Dopo conferma riusa i dati di anteprima_voce_computo. "
        : "Mostra prima e dopo e chiedi conferma. ") +
      "Aggiunge o modifica una voce ordinaria in bozza. Passa voce_id solo per modifica. Indica tutti i valori, compresi quelli invariati, fino a quattro decimali. Conserva le misure originarie e i totali di estrazione.",
    inputSchema: {
      ...schemaAcq({ ...richiesti, voce_id: idAcq }),
      required: Object.keys(richiesti),
    },
    handler: async (_, ctx, a) => {
      if (
        (a.operazione === "modifica") !== Boolean(a.voce_id)
      ) throw new ToolError("Specifica voce_id solo per una modifica.");
      const db = clienteUtente(ctx);
      const parametri = {
        p_company: ctx.company_id,
        p_commessa: a.commessa_id,
        p_computo: a.computo_id,
        p_voce: a.voce_id ?? null,
        p_descrizione: stringaRev(a.descrizione),
        p_unita: stringaRev(a.unita),
        p_quantita: a.quantita,
        p_prezzo: a.prezzo,
        p_motivo: stringaRev(a.motivo),
      };
      const { data, error } = await db.rpc("mcp_voce_computo", {
        ...parametri,
        p_versione: null,
        p_richiesta: null,
      });
      if (error || !data?.versione) {
        throw new ToolError(
          "Controlla permessi, bozza, tipo di voce e valori.",
        );
      }
      const { versione, ...piano } = data;
      const revisione = await firmaAcq(ctx, [
        "voce_computo",
        parametri,
        versione,
      ]);
      const avviso =
        "Misure e totali del documento di origine restano invariati. Verifica le quantità e il riepilogo prima di approvare.";
      if (!scrivi) return { ...piano, revisione, avviso };
      if (!ctx.requestId || a.revisione !== revisione) {
        throw new ToolError(
          "Ripeti l’anteprima della voce e chiedi nuova conferma.",
        );
      }
      const esito = await db.rpc("mcp_voce_computo", {
        ...parametri,
        p_versione: versione,
        p_richiesta: ctx.requestId,
      });
      if (esito.error || !esito.data?.salvata) {
        throw new ToolError(
          "Salvataggio non confermato. Rileggi la bozza prima di procedere.",
        );
      }
      return { ...esito.data, avviso };
    },
  };
}
type MisuraSuperficie = {
  descrizione: string;
  parti: number;
  lunghezza_m: number;
  altezza_m: number;
  segno: "aggiungi" | "sottrai";
};
const prezzoSuperficie = { type: "number", minimum: 0, maximum: 99999999.9999 };
const dimensioneSuperficie = {
  type: "number",
  minimum: 0.0001,
  maximum: 100000,
};
const simulaSuperficie: ToolDef = {
  name: "simula_superficie_computo",
  scope: "orders:read",
  description:
    "Calcola una superficie in m² con le misure fornite e confronta due prezzi unitari netti. Chiedi quali aperture sottrarre. Non legge né modifica computi, non crea varianti.",
  inputSchema: {
    ...schemaAcq({
      descrizione: testoRev(500),
      prezzo_mq: prezzoSuperficie,
      alternativa_mq: prezzoSuperficie,
      misure: {
        type: "array",
        minItems: 1,
        maxItems: 500,
        items: schemaAcq({
          descrizione: testoRev(160),
          parti: { type: "integer", minimum: 1, maximum: 100000 },
          lunghezza_m: dimensioneSuperficie,
          altezza_m: dimensioneSuperficie,
          segno: {
            type: "string",
            enum: ["aggiungi", "sottrai"],
            description:
              "Sottrai solo le superfici da detrarre esplicitamente indicate.",
          },
        }),
      },
    }),
    required: ["descrizione", "prezzo_mq", "misure"],
  },
  handler: async (_, ctx, a) => {
    if (ctx.kind !== "oauth" || ctx.ambito !== "azienda" || !ctx.company_id) {
      throw new ToolError("Serve un collegamento personale aziendale.");
    }
    const misure = a.misure as MisuraSuperficie[];
    const voce = {
      descrizione: stringaRev(a.descrizione),
      unita: "mq",
      quantita: "",
      detrazione: false,
      misure: misure.map((m, i) => ({
        id: String(i),
        descrizione: m.descrizione.trim(),
        parti: String(m.segno === "sottrai" ? -m.parti : m.parti),
        lunghezza: String(m.lunghezza_m),
        larghezza: "",
        altezza: String(m.altezza_m),
        formula: "",
      })),
    };
    const valuta = (prezzo: number) => {
      if (Math.abs(arrotondaDecimale(prezzo, 4) - prezzo) > 1e-9) {
        throw new ToolError("Usa al massimo quattro decimali per il prezzo.");
      }
      const r = calcolaVoce({ ...voce, prezzo: String(prezzo) });
      if (
        r.errori.length || r.quantita == null || r.quantita <= 0 ||
        r.importo == null || r.misure.includes(0)
      ) {
        throw new ToolError(
          "Verifica prezzi, misure e aperture. La superficie netta e ogni parziale in valore assoluto devono essere positivi dopo l’arrotondamento.",
        );
      }
      return { ...r, importo: r.importo };
    };
    const base = valuta(Number(a.prezzo_mq));
    const confronto = a.alternativa_mq === undefined
      ? null
      : valuta(Number(a.alternativa_mq));
    return {
      descrizione: voce.descrizione,
      misure,
      parziali_mq: base.misure,
      quantita_mq: base.quantita,
      prezzo_mq: base.prezzo,
      importo: base.importo,
      alternativa: confronto
        ? {
          prezzo_mq: confronto.prezzo,
          importo: confronto.importo,
          differenza: arrotondaDecimale(confronto.importo - base.importo),
        }
        : null,
      nota:
        "Importi in euro al netto dell’IVA. Ogni misura è arrotondata a due decimali prima della somma. Nessuna variante creata.",
      salvata: false,
    };
  },
};

export const REVISIONI_CANTIERE_MCP: ToolDef[] = [
  simulaSuperficie,
  voceComputoRev(false),
  voceComputoRev(true),
  {
    name: "storico_rapportino",
    scope: "orders:read",
    description:
      "Motivi e campi modificati nelle rettifiche del rapportino, 25 alla volta.",
    inputSchema: paginaRev(rapportoRev),
    handler: async (_, ctx, a) => {
      await leggiRapporto(ctx, a);
      const p = await elencoRev(
        clienteUtente(ctx).from("rapportino_modifiche").select(
          "id,fatta_il,motivo,prima,dopo",
        ).eq("company_id", ctx.company_id!).eq("order_id", a.commessa_id).eq(
          "rapportino_id",
          a.rapportino_id,
        ).order("fatta_il", { ascending: false }).order("id"),
        a,
      );
      return {
        ...p,
        righe: p.righe.map((x) => ({
          id: x.id,
          fatta_il: x.fatta_il,
          motivo: x.motivo,
          campi: [
            ...Object.keys(datiRapporto),
            "stato",
            "approvato",
            "voce",
          ].filter((k) => (x.prima as ArgRev)?.[k] !== (x.dopo as ArgRev)?.[k]),
        })),
      };
    },
  },
  {
    name: "voci_rapportino",
    scope: "orders:read",
    description:
      "Voci libere, quantità, costi e prezzi del rapportino, 25 alla volta.",
    inputSchema: paginaRev(rapportoRev),
    handler: async (_, ctx, a) => {
      await leggiRapporto(ctx, a);
      const p = await elencoRev(righeRev(ctx, a).order("id"), a);
      return {
        ...p,
        righe: p.righe.map((v) => ({
          id: v.id,
          descrizione: v.descrizione,
          quantita: v.quantita,
          unita: v.unita,
          costo_unitario: v.costo_unitario,
          vendita_unitaria: v.vendita_unitaria,
          viaggio: Boolean(v.viaggio),
        })),
      };
    },
  },
  rettificaRev(false, false),
  rettificaRev(false, true),
  rettificaRev(true, false),
  rettificaRev(true, true),
  {
    name: "computi_commessa",
    scope: "orders:read",
    description:
      "Computi metrici della commessa con stati, totali e varianti, 25 alla volta.",
    inputSchema: paginaRev({ commessa_id: idAcq }),
    handler: async (_, ctx, a) =>
      elencoRev(
        caricaComputi(ctx, a).order("created_at", { ascending: false }).order(
          "id",
        ),
        a,
      ),
  },
  {
    name: "voci_computo_commessa",
    scope: "orders:read",
    description:
      "Voci e misure di un computo della commessa, inclusi prezzi e riferimenti all’originale, 25 alla volta.",
    inputSchema: paginaRev(computoRev),
    handler: async (_, ctx, a) => {
      await leggiComputo(ctx, a);
      return elencoRev(
        clienteUtente(ctx).from("computo_voci_estratte").select(
          "id,ordine,numero_ordine,codice_voce,codice_tariffa,descrizione_breve,unita_misura,quantita,prezzo_unitario_computo,importo_computo,categoria,is_included,is_modified,voce_origine_id,misure:computo_voci_misure(id,ordine,descrizione,parti_uguali,lunghezza,larghezza,altezza_peso,quantita,formula)",
        ).eq("company_id", ctx.company_id!).eq(
          "computo_upload_id",
          a.computo_id,
        ).eq("misure.company_id", ctx.company_id!).order("ordine").order("id")
          .order("ordine", { referencedTable: "misure" }),
        a,
      );
    },
  },
  varianteRev(false),
  varianteRev(true),
];
