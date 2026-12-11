// MP02 — Legge, non scrive: ore lavorate, orario di entrata/uscita e rapportino di OGGI (o
// del giorno chiesto) dell'operaio che scrive. Mai di un collega.
//
// Prima non esisteva: a «quante ore ho lavorato oggi?» il modello non aveva nessuno strumento
// e rispondeva inventando un orario plausibile (09/12/2026, provato dal vivo con Marco Verdi:
// «8 ore dalle 8:00 alle 17:00» senza aver letto niente, con il rapportino vero respinto a 4 ore).

import type { ToolCtx, ToolResult, ToolDef } from "../shared/types.ts";
import { errResult, okResult } from "../shared/types.ts";
import { profiliDelPersonale } from "../shared/cantieriAperti.ts";
import { eRapportoCliente } from "../../../_shared/rapportoGiornaliero.ts";

export const leggiMiaGiornataDef: Omit<ToolDef, "handler"> = {
  name: "leggi_mia_giornata",
  description:
    "Legge (non scrive) le ore lavorate, l'orario di entrata/uscita e il rapportino dell'operaio stesso per un giorno. " +
    "Usa SEMPRE questo strumento per «quante ore ho lavorato», «a che ora sono entrato/uscito», «ho mandato il rapportino di oggi»: mai rispondere a memoria.",
  parameters: {
    type: "object",
    properties: {
      data: { type: "string", description: "YYYY-MM-DD, default oggi" },
    },
    additionalProperties: false,
  },
  requires_grants: ["rapportino.read_own"],
};

interface RigaRapportino {
  order_id: string;
  ore_lavorate: number | string | null;
  ore_straordinario: number | string | null;
  stato: string | null;
  lavoro_completato: boolean | null;
  firma_cliente_url: string | null;
}

// hr_giornate.prima_entrata/ultima_uscita sono `time without time zone` (già ora di Roma,
// «21:00:00»): un new Date("21:00:00") non è una data valida e faceva esplodere lo strumento
// con «Problema tecnico» (09/12/2026, provato dal vivo con Marco subito dopo un'entrata).
function oraLocale(valore: string | null): string | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(valore ?? ""));
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

function numeroItaliano(n: number | string | null): string {
  const v = typeof n === "string" ? Number.parseFloat(n) : n;
  if (v == null || Number.isNaN(v)) return "0";
  return String(v).replace(".", ",");
}

const STATO_LABEL: Record<string, string> = {
  bozza: "bozza, non ancora inviato",
  inviato: "inviato all'ufficio, in attesa di approvazione",
  approvato: "approvato dall'ufficio",
  rifiutato: "respinto dall'ufficio",
};

export async function leggiMiaGiornata(
  ctx: ToolCtx,
  args: { data?: string },
): Promise<ToolResult<{ giornata: unknown; rapportini: RigaRapportino[] }>> {
  if (!ctx.user_id && !ctx.employee_id) return errResult("no_user_id", "Non riesco a identificarti.");
  const data = args.data && /^\d{4}-\d{2}-\d{2}$/.test(args.data) ? args.data
    : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome" }).format(new Date());

  const profili = await profiliDelPersonale(ctx);
  let giornata: { ore_lavorate: number | string | null; ore_straordinario: number | string | null; ore_pausa: number | string | null; prima_entrata: string | null; ultima_uscita: string | null; anomalia: boolean | null; anomalia_motivo: string | null } | null = null;
  if (profili.length > 0) {
    const { data: righe, error } = await ctx.supabase.from("hr_giornate")
      .select("ore_lavorate, ore_straordinario, ore_pausa, prima_entrata, ultima_uscita, anomalia, anomalia_motivo")
      .eq("company_id", ctx.company_id).in("profilo_id", profili).eq("data", data).limit(1);
    if (error) return errResult("giornata_lookup_failed", "Non riesco a leggere la tua giornata adesso. Riprova tra poco.");
    giornata = righe?.[0] ?? null;
  }

  let rapportini: RigaRapportino[] = [];
  if (ctx.user_id) {
    const { data: righe, error } = await ctx.supabase.from("campo_rapportini")
      .select("order_id, ore_lavorate, ore_straordinario, stato, lavoro_completato, firma_cliente_url")
      .eq("company_id", ctx.company_id).eq("user_id", ctx.user_id).eq("data_lavoro", data);
    if (error) return errResult("rapportino_lookup_failed", "Non riesco a leggere il tuo rapportino adesso. Riprova tra poco.");
    rapportini = ((righe ?? []) as RigaRapportino[]).filter((r) => !eRapportoCliente(r));
  }

  if (!giornata && rapportini.length === 0) {
    return okResult(
      { giornata: null, rapportini: [] },
      `Per il ${data.split("-").reverse().join("/")} non risulta né una timbratura né un rapportino: non hai ancora segnato niente.`,
    );
  }

  const righeTesto: string[] = [];
  if (giornata) {
    const entrata = oraLocale(giornata.prima_entrata);
    const uscita = oraLocale(giornata.ultima_uscita);
    const orario = entrata && uscita ? `dalle ${entrata} alle ${uscita}` : entrata ? `entrato alle ${entrata}, non ancora uscito` : "nessuna timbratura";
    const straordinario = Number.parseFloat(String(giornata.ore_straordinario ?? 0)) > 0 ? ` (+${numeroItaliano(giornata.ore_straordinario)}h di straordinario)` : "";
    righeTesto.push(`Timbratura: ${orario}, ${numeroItaliano(giornata.ore_lavorate)}h lavorate${straordinario}.`);
    if (giornata.anomalia) righeTesto.push(`Anomalia: ${giornata.anomalia_motivo ?? "da verificare con l'ufficio"}.`);
  }
  if (ctx.supabase && rapportini.length > 0) {
    const ids = [...new Set(rapportini.map((r) => r.order_id))];
    const { data: ordini } = await ctx.supabase.from("orders").select("id, order_code, description").in("id", ids);
    const nomeOrdine = new Map(((ordini ?? []) as Array<{ id: string; order_code: string | null; description: string | null }>).map((o) => [o.id, o.order_code ?? o.description ?? "cantiere"]));
    for (const r of rapportini) {
      const stato = STATO_LABEL[String(r.stato ?? "")] ?? String(r.stato ?? "sconosciuto");
      righeTesto.push(`Rapportino ${nomeOrdine.get(r.order_id) ?? "cantiere"}: ${numeroItaliano(r.ore_lavorate)}h — ${stato}.`);
    }
  }

  return okResult({ giornata, rapportini }, righeTesto.join("\n"));
}
