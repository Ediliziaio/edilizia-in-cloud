import { leggiFirma, scaricaOriginale } from "./originaleFirmato.ts";
import { clienteUtente, URL_APP } from "./aziendaTools.ts";
import { sha256Hex, type ToolDef, ToolError } from "./lib.ts";
import { canonicalJson } from "./protocol.ts";
import {
  installmentsToLegacyColumns,
  prefillDaPreventivo,
} from "../_shared/calcoloCommessa.mjs";

type RigaNativa = {
  name: string;
  quantity: number;
  line_total: number;
  vat_rate: number;
  item_category: string;
  custom_field_values?: { computo?: { capitolo?: string } };
};
type RataNativa = {
  position: number;
  label: string;
  amount: number;
  type: string;
  trigger_evento: string;
  importo_da_misurare: boolean;
};
const centesimiComputo = (x: number) => Math.round(Number(x) * 100);

export function commessaComputoMcp(scrivi: boolean): ToolDef {
  return {
    name: scrivi
      ? "converti_preventivo_computo"
      : "anteprima_commessa_preventivo_computo",
    scope: scrivi ? "orders:write" : "orders:read",
    conferma: scrivi,
    description: scrivi
      ? "Dopo conferma converte il contratto nativo già accettato, con il codice dell’anteprima. Non firma e non accetta offerte."
      : "Verifica il contratto già accettato del computo. Mostra capitoli, importi e rate prima della conversione. Se serve completare dati apri la scheda indicata.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        bozza_id: { type: "string", format: "uuid" },
        ...(scrivi
          ? { codice: { type: "string", pattern: "^[a-f0-9]{64}$" } }
          : {}),
      },
      required: scrivi ? ["bozza_id", "codice"] : ["bozza_id"],
    },
    handler: async (admin, ctx, args) => {
      const db = clienteUtente(ctx), azienda = ctx.company_id!;
      const bozza = await db.from("computo_preventivo_drafts").select(
        "id,revision",
      ).eq("company_id", azienda).eq("id", args.bozza_id).maybeSingle();
      if (bozza.error || !bozza.data) {
        throw new ToolError("Computo non disponibile.");
      }
      const contratto = () =>
        db.from("quotes").select(
          "id,company_id,status,source,version,quote_number,title,client_name,customer_id,subtotal,discount_amount,vat_amount,total,signed_at,payment_phases,payment_method,ritenuta_garanzia,financing_amount,financing_table_id,bonus_lines",
        )
          .eq("company_id", azienda).eq(
            "source",
            "modulo:computo:" + bozza.data!.id,
          ).is("deleted_at", null).maybeSingle();
      const { data: q, error } = await contratto();
      if (
        error || !q || !q.signed_at ||
        !["accettata", "convertita"].includes(q.status) ||
        !Number.isInteger(q.version)
      ) {
        throw new ToolError(
          "Serve il contratto nativo firmato e accettato nel gestionale.",
        );
      }
      const ordineEsistente = async () => {
        const o = await db.from("orders_visibili").select(
          "id,order_code,total_amount,vat_rate",
        ).eq("company_id", azienda).eq("quote_id", q.id).is("deleted_at", null)
          .maybeSingle();
        if (o.error) {
          throw new ToolError("Collegamento alla commessa non verificabile.");
        }
        return o.data;
      };
      const collegamento = (id: string) => URL_APP + "/azienda/ordini/" + id;
      if (q.status === "convertita") {
        const o = await ordineEsistente();
        if (!o?.id) throw new ToolError("Commessa convertita non accessibile.");
        return {
          gia_convertita: true,
          order_id: o.id,
          apri: collegamento(o.id),
        };
      }
      const firma = await leggiFirma(db, azienda, "quote", q.id);
      if (!firma) {
        throw new ToolError(
          "Firma digitale non verificabile. Controlla l’originale in EIC.",
        );
      }
      await scaricaOriginale(admin, db, ctx, firma);
      const manuale = (
        motivo =
          "Verifica importi, aliquote, piano di pagamento e condizioni particolari prima di salvare in EIC.",
      ) => {
        if (scrivi) {
          throw new ToolError(
            "Dati incompleti o cambiati. Riapri il contratto in EIC.",
          );
        }
        return {
          richiede_app: true,
          apri: URL_APP + "/azienda/ordini/nuovo?quote_id=" + q.id,
          motivo,
        };
      };
      if (await ordineEsistente()) {
        throw new ToolError(
          "Esiste una commessa collegata. Controlla lo stato del contratto.",
        );
      }
      if (!q.customer_id) {
        return manuale("Collega il cliente dell’anagrafica al contratto.");
      }
      if (!q.title) return manuale("Completa il titolo della commessa.");
      if (q.ritenuta_garanzia) {
        return manuale("Verifica ritenuta e svincolo nel piano pagamenti.");
      }
      const cliente = await db.from("profiles").select("id,customer_type").eq(
        "company_id",
        azienda,
      ).eq("id", q.customer_id).is("deleted_at", null).maybeSingle();
      if (
        cliente.error || !cliente.data ||
        cliente.data.customer_type === "appaltatore"
      ) {
        return manuale(
          "Verifica l’anagrafica del committente e il tipo di contratto.",
        );
      }
      const v = await db.from("quote_items").select(
        "id,name,quantity,line_total,vat_rate,item_category,custom_field_values,sort_order,is_optional",
        { count: "exact" },
      )
        .eq("company_id", azienda).eq("quote_id", q.id).order("sort_order")
        .order("id").limit(201);
      if (
        v.error || !v.data?.length || v.count !== v.data.length || v.count > 200
      ) {
        return manuale(
          "Verifica che il contratto contenga da 1 a 200 lavorazioni leggibili.",
        );
      }
      const pre = prefillDaPreventivo(q, v.data);
      const rate: RataNativa[] = pre.installments;
      const capitoli = new Map<string, number>();
      for (const r of v.data) {
        const voce = r as RigaNativa;
        const nome = voce.custom_field_values?.computo?.capitolo?.trim();
        if (
          !nome || nome.length > 160 || r.is_optional || !Number(r.quantity) ||
          voce.item_category !== "posa" || voce.line_total == null ||
          voce.vat_rate == null || Number(voce.vat_rate) !== pre.vatRate
        ) return manuale();
        capitoli.set(
          nome,
          (capitoli.get(nome) ?? 0) + centesimiComputo(voce.line_total),
        );
      }
      const totale = centesimiComputo(q.total);
      if (
        !Number.isSafeInteger(totale) || totale <= 0 || !pre.totalAmount ||
        pre.hasFinancing || pre.bonusLines.length ||
        pre.computoDraftId !== bozza.data.id ||
        [...capitoli.values()].some((n) => !(n > 0)) ||
        centesimiComputo(pre.totalAmount) + centesimiComputo(q.vat_amount) !==
          totale ||
        !rate.length || rate.length > 3 ||
        rate.length !== q.payment_phases?.length ||
        rate.some((r, i) =>
          !r.label || !(r.amount > 0) || r.importo_da_misurare ||
          r.type !== (i === rate.length - 1 ? "balance" : "deposit") ||
          ![
            "data_fissa",
            "firma_contratto",
            "accettazione_preventivo",
            "inizio_lavori",
            "fine_lavori",
          ].includes(
            r.trigger_evento,
          ) ||
          (q.payment_phases[i].evento &&
            q.payment_phases[i].evento !== r.trigger_evento)
        ) ||
        rate.reduce((n, r) => n + centesimiComputo(r.amount), 0) !== totale
      ) return manuale();
      const stato = await db.from("order_statuses").select("id,name").eq(
        "company_id",
        azienda,
      )
        .order("is_default", { ascending: false, nullsFirst: false }).order(
          "position",
        ).order("created_at").order("id").limit(1).maybeSingle();
      const numero = await db.rpc("prossimo_numero_commessa", {
        p_company_id: azienda,
      });
      if (stato.error || !stato.data?.id || numero.error || !numero.data) {
        return manuale();
      }
      const ordine = {
        company_id: azienda,
        customer_id: q.customer_id,
        current_status_id: stato.data.id,
        description: pre.description,
        order_code: numero.data,
        total_amount: pre.totalAmount,
        vat_rate: pre.vatRate,
        payment_type: "standard",
        payment_method: pre.paymentMethod,
        ...installmentsToLegacyColumns(rate),
      };
      const codice = await sha256Hex(
        canonicalJson({
          firma: firma.hash,
          grant: ctx.id,
          utente: ctx.created_by,
          bozza: bozza.data,
          q,
          voci: v.data,
          ordine,
          rate,
        }),
      );
      if (!scrivi) {
        return {
          codice,
          cliente: q.client_name,
          contratto: q.quote_number,
          versione: q.version,
          numero_commessa: numero.data,
          titolo: pre.description,
          stato: stato.data.name,
          imponibile: pre.totalAmount,
          totale: q.total,
          rate,
          capitoli: [...capitoli].map(([nome, n]) => ({
            nome,
            lavori_prima_dello_sconto: n / 100,
          })),
          numero_voci: v.count,
        };
      }
      if (args.codice !== codice) {
        throw new ToolError("Contratto o piano cambiato. Ripeti l’anteprima.");
      }
      const esito = await Promise.resolve(
        db.rpc("crea_commessa_preventivo_atomic", {
          p_quote_id: q.id,
          p_quote_version: q.version,
          p_order_data: ordine,
          p_items: [],
          p_installments: rate,
        }),
      ).catch(() => null);
      const [o, dopo] = await Promise.all([ordineEsistente(), contratto()]);
      if (
        !o?.id || dopo.error || dopo.data?.id !== q.id ||
        dopo.data?.status !== "convertita" || o.order_code !== numero.data ||
        Number(o.total_amount) !== pre.totalAmount || o.vat_rate == null ||
        Number(o.vat_rate) !== pre.vatRate ||
        (esito?.data?.id && esito.data.id !== o.id)
      ) {
        throw new ToolError(
          "Conversione non confermata. Verifica prima di riprovare.",
        );
      }
      const [fasi, piano] = await Promise.all([
        db.from("order_work_phases_visibili").select("name").eq(
          "company_id",
          azienda,
        ).eq("order_id", o.id),
        db.from("order_installments_visibili").select(
          "position,label,amount,type,trigger_evento",
        ).eq("order_id", o.id).order("position"),
      ]);
      const verificata = !fasi.error && !piano.error &&
        fasi.data?.length === capitoli.size &&
        new Set(fasi.data.map((r) => r.name)).size === capitoli.size &&
        fasi.data.every((r) => capitoli.has(r.name)) &&
        piano.data?.length === rate.length &&
        piano.data.every((r, i) =>
          r.position === rate[i].position && r.type === rate[i].type &&
          r.trigger_evento === rate[i].trigger_evento &&
          r.label === rate[i].label &&
          centesimiComputo(r.amount) === centesimiComputo(rate[i].amount)
        );
      return {
        order_id: o.id,
        apri: collegamento(o.id),
        verificata,
        avviso: verificata
          ? "Completa date e squadre nel piano lavori."
          : "Commessa già creata. Verifica fasi e rate in EIC senza ripetere.",
      };
    },
  };
}
