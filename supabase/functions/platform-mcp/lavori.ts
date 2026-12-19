import { type KeyCtx, type ToolDef, ToolError } from "./lib.ts";
import { destinazioneNegata } from "./permessiStrumenti.ts";
import { interventoNegato } from "./modelliTools.ts";

// Mantiene solo i dati che servono per rivalutare i permessi sulla destinazione.
export function controlliPasso(nome: string, a: Record<string, unknown>) {
  return {
    ...((nome === "converti_commessa_intervento" ||
        nome === "bozza_email_preventivo" ||
        nome === "collega_preventivo_opportunita")
      ? { chiave: a.chiave }
      : {}),
    ...(nome === "crea_preventivo_intervento"
      ? {
        chiave: a.chiave,
        voci: Array.isArray(a.voci) && a.voci.some((v) => v?.famiglia_id)
          ? [{ famiglia_id: true }]
          : [],
      }
      : {}),
    ...(nome === "crea_preventivo_fotovoltaico"
      ? { chiave: "fotovoltaico/" + a.modello }
      : {}),
    ...(nome === "assegna_responsabile" ? { tipo: a.tipo } : {}),
    ...(nome === "disegna_planimetria"
      ? { commessa: !!a.commessa, preventivo: !!a.preventivo }
      : {}),
    ...(nome === "crea_commessa" && a.importo != null ? { importo: true } : {}),
    ...(["crea_opportunita", "aggiorna_opportunita"].includes(nome) &&
        a.value != null
      ? { value: true }
      : {}),
  };
}
export function riferimentiPasso(result: unknown) {
  const ids: Record<string, string> = {};
  if (result && typeof result === "object") {
    for (const [k, v] of Object.entries(result)) {
      if (
        [
          "id",
          "progetto_id",
          "quote_id",
          "commessa_id", "rapportino_id", "computo_id", "voce_id",
          "order_id",
          "pratica_id",
          "ordine_id",
          "ddt_id",
          "famiglia_id",
          "contatto_id",
          "opportunita_id",
          "planimetria_id",
          "intervento_id",
          "lotto_id",
          "articolo_id",
          "fattura_id",
          "ricezione_id",
          "post_id",
          "contact_id",
          "opportunity_id",
          "outbox_id",
        ].includes(k) &&
        typeof v === "string" &&
        /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
      ) ids[k] = v;
    }
  }
  return ids;
}
export function statoLavoro(
  trova: (nome: string) => ToolDef | undefined,
  visibile: (ctx: KeyCtx, t: ToolDef) => boolean,
): ToolDef {
  return {
    name: "stato_lavoro",
    scope: "tasks:read",
    description:
      "Riprendi un lavoro del collegamento corrente. Senza lavoro_id elenca i passi recenti, dal più nuovo. Non ripetere scritture incerte. Per le proposte verifica stato_proposta. Prima di continuare rileggi i dati del gestionale.",
    inputSchema: {
      type: "object",
      properties: {
        lavoro_id: { type: "string", format: "uuid" },
        offset: { type: "integer", minimum: 0, maximum: 1000000 },
      },
      additionalProperties: false,
    },
    handler: async (admin, ctx, args) => {
      const offset = Number(args.offset ?? 0);
      const { data, error } = await admin.rpc("mcp_passi_lavoro", {
        p_grant: ctx.id,
        p_actor: ctx.created_by,
        p_company: ctx.company_id,
        p_ambito: ctx.ambito,
        p_lavoro: args.lavoro_id ?? null,
        p_offset: offset,
      });
      if (error || !Array.isArray(data)) {
        throw new ToolError(
          "Cronologia non disponibile. Non ripetere le operazioni.",
        );
      }
      const passi = [];
      for (const r of data.slice(0, 25)) {
        const t = trova(r.strumento);
        if (
          !t?.scope || t.scope.endsWith(":read") || !visibile(ctx, t) ||
          !r.controlli ||
          destinazioneNegata(ctx.attore, t.name, r.controlli) ||
          interventoNegato(ctx, t.name, r.controlli.chiave)
        ) continue;
        const refs = riferimentiPasso(r.riferimenti);
        const controllo = refs.progetto_id && r.controlli.chiave
          ? {
            strumento: t.name === "converti_commessa_intervento"
              ? "anteprima_commessa_intervento"
              : "dettaglio_preventivo_intervento",
            parametri: {
              chiave: r.controlli.chiave,
              progetto_id: refs.progetto_id,
            },
          }
          : refs.ddt_id
          ? {
            strumento: "verifica_righe_ddt",
            parametri: { ddt_id: refs.ddt_id },
          }
          : refs.ordine_id
          ? {
            strumento: "dettaglio_ordine_acquisto",
            parametri: { ordine_id: refs.ordine_id },
          }
          : refs.quote_id
          ? {
            strumento: "voci_preventivo",
            parametri: { preventivo: refs.quote_id },
          }
          : refs.post_id
          ? {
            strumento: "anteprima_post_social",
            parametri: { post_id: refs.post_id },
          }
          : undefined;
        const lettura = controllo && trova(controllo.strumento);
        const verifica = lettura && visibile(ctx, lettura) &&
            !interventoNegato(ctx, lettura.name, r.controlli.chiave)
          ? controllo
          : undefined;
        passi.push({
          lavoro_id: r.lavoro_id,
          request_id: r.request_id,
          strumento: t.name,
          stato: r.stato,
          iniziato_il: r.iniziato_il,
          completato_il: r.completato_il,
          proposta_id: r.proposta_id,
          ...(r.stato === "eseguita"
            ? {
              riferimenti: refs,
              verifica,
              chiave: r.controlli.chiave,
            }
            : {}),
        });
      }
      return {
        passi,
        prossimo_offset: data.length > 25 ? offset + 25 : null,
        avviso:
          "Solo passaggi autorizzati. Eseguita indica il completamento dello strumento, non la consegna di un invio. Se l’esito è incerto verifica nell’app.",
      };
    },
  };
}
