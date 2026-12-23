import { supabase } from "@/integrations/supabase/client";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { unisciMotivi, type MotivoPerdita } from "@/lib/opportunita/motiviPerdita";
import { leggiInneschi, type Innesco } from "@/components/admin/report-lead/automazioni";
import type { Trattativa } from "./dati";

export interface Regole { passi: Map<string, { pipeline: string; chiude: boolean }>; inneschi: Innesco[]; motivi: MotivoPerdita[] }

/** Cosa succede spostando o chiudendo: passi che chiudono, automazioni accese, motivi di perdita. */
export async function leggiRegole(): Promise<Regole> {
  const [passi, inneschi, motivi] = await Promise.all([
    supabase.from("marketing_pipeline_stages").select("id, name, auto_status, pipeline_id, marketing_pipelines!inner(company_id)").eq("marketing_pipelines.company_id", PLATFORM_ADMIN_COMPANY_ID),
    leggiInneschi(),
    supabase.from("opportunity_loss_reasons").select("id, label").eq("company_id", PLATFORM_ADMIN_COMPANY_ID).order("position"),
  ]);
  const errore = passi.error ?? motivi.error;
  if (errore) throw errore;
  return {
    passi: new Map((passi.data ?? []).map((p) => [p.id, { pipeline: p.pipeline_id, chiude: p.auto_status ? p.auto_status !== "open" : /\b(vint|pers)[oaie]\b/i.test(p.name) }])),
    inneschi,
    motivi: unisciMotivi(motivi.data ?? []),
  };
}

/** Il nome dell'automazione che partirebbe entrando nel passo. */
export function innescoPasso(regole: Regole, passo: string): string | undefined {
  const pipeline = regole.passi.get(passo)?.pipeline;
  return regole.inneschi.find((i) => i.tipo === "pipeline_stage_change" && (!i.pipeline || i.pipeline === pipeline) && (!i.passo || i.passo === passo))?.flusso;
}
/** Il nome dell'automazione che partirebbe chiudendo come persa una di queste trattative. */
export function innescoPersa(regole: Regole, trattative: Trattativa[]): string | undefined {
  const pipeline = new Set(trattative.map((t) => t.passo && regole.passi.get(t.passo)?.pipeline));
  return regole.inneschi.find((i) => i.tipo === "opportunity_lost" && (!i.pipeline || pipeline.has(i.pipeline)))?.flusso;
}

export type Mossa = { tipo: "passo"; passo: string } | { tipo: "persa"; motivo: string };
type Valori = TablesUpdate<"marketing_opportunities">;
/** Dopo una caduta di rete non si sa cosa è stato salvato. */
export class EsitoIncerto extends Error {}

/**
 * Cambia le trattative che sono ancora come si vedono (un collega può averle già mosse) e dice quali.
 * A blocchi: gli id viaggiano nell'indirizzo della richiesta, che ha una lunghezza massima.
 */
async function cambia(righe: Trattativa[], gruppo: (t: Trattativa) => string, stato: string, valori: (t: Trattativa) => Valori): Promise<Set<string>> {
  const gruppi = new Map<string, Trattativa[]>();
  for (const t of righe) gruppi.set(gruppo(t), [...(gruppi.get(gruppo(t)) ?? []), t]);
  const salvate = new Set<string>();
  for (const g of gruppi.values()) for (let i = 0; i < g.length; i += 100) {
    const blocco = g.slice(i, i + 100), ids = blocco.map((t) => t.id), passo = blocco[0].passo!, nuovi = valori(blocco[0]);
    let { data, error } = await supabase.from("marketing_opportunities").update(nuovi).eq("company_id", PLATFORM_ADMIN_COMPANY_ID).is("deleted_at", null)
      .in("id", ids).eq("status", stato).eq("stage_id", passo).select("id");
    // La risposta può perdersi dopo il salvataggio: si rilegge invece di dire «non salvata».
    if (error) ({ data, error } = await supabase.from("marketing_opportunities").select("id").eq("company_id", PLATFORM_ADMIN_COMPANY_ID).in("id", ids)
      .eq("status", nuovi.status ?? stato).eq("stage_id", nuovi.stage_id ?? passo));
    if (error) throw new EsitoIncerto();
    for (const r of data ?? []) salvate.add(r.id);
  }
  return salvate;
}

export function applica(righe: Trattativa[], mossa: Mossa) {
  return cambia(righe, (t) => t.passo!, "open", () => mossa.tipo === "passo" ? { stage_id: mossa.passo } : { status: "lost", lost_reason_category: mossa.motivo });
}

/** Rimette le trattative com'erano: giorni di fermo, storico dei passi e motivo compresi. */
export async function annulla(righe: Trattativa[], mossa: Mossa, motivi: MotivoPerdita[]): Promise<Set<string>> {
  if (mossa.tipo === "persa") {
    const prima = (t: Trattativa) => motivi.some((m) => m.value === t.motivo) ? t.motivo : null;
    return cambia(righe, (t) => t.passo + "|" + prima(t), "lost", (t) => ({ status: "open", lost_reason_category: prima(t) }));
  }
  const { data, error } = await supabase.rpc("admin_annulla_spostamento" as never, { p_da: mossa.passo, p_righe: righe.map((t) => ({ id: t.id, passo: t.passo, dal: t.nel_passo_dal })) } as never);
  if (error) throw new EsitoIncerto();
  return new Set(data as unknown as string[]);
}
