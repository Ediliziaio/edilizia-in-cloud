import { supabase } from "@/integrations/supabase/client";
import type { InterventoEdilizio } from "../../../shared/planimetrie/interventiEdilizi.ts";

export interface ImpiantoInstallatoReale {
  id: string; company_id: string; codice: string | null; tipo_impianto: string;
  marca: string | null; modello: string | null; matricola: string | null;
  garanzia_scadenza: string | null; attivo: boolean | null;
}
export interface VerbaleInstallatoReale {
  id: string; company_id: string; impianto_id: string | null; ticket_id: string;
  numero: number; data_intervento: string; stato_chiusura: string | null; firmato_tecnico_at: string | null;
}
export interface AmbitoInstallatoReale { aziendaId: string; soloAssegnatiA?: string }
type ClientLettura = Pick<typeof supabase, "from">;
const CAMPI_IMPIANTO = "id,company_id,codice,tipo_impianto,marca,modello,matricola,garanzia_scadenza,attivo";

/** I risultati restano limitati all'azienda attiva e, se richiesto, agli impianti assegnati. */
export async function cercaImpiantiInstallati(ambito: AmbitoInstallatoReale, ricerca = "", id?: string, client: ClientLettura = supabase): Promise<ImpiantoInstallatoReale[]> {
  if (!ambito.aziendaId) return [];
  let q = client.from("impianti_cliente").select(ambito.soloAssegnatiA
    ? `${CAMPI_IMPIANTO},piani:piani_manutenzione!piani_manutenzione_impianto_company_fkey!inner(tecnico_preferito,company_id)`
    : CAMPI_IMPIANTO).eq("company_id", ambito.aziendaId);
  if (ambito.soloAssegnatiA) q = q.eq("piani.tecnico_preferito", ambito.soloAssegnatiA).eq("piani.company_id", ambito.aziendaId);
  if (id) q = q.eq("id", id);
  else {
    q = q.eq("attivo", true);
    // Non inserire sintassi PostgREST proveniente dal campo di ricerca.
    const termine = ricerca.replace(/[^\p{L}\p{N}\s-]/gu, " ").trim().slice(0, 80);
    if (termine) q = q.or(["codice", "marca", "modello", "matricola", "tipo_impianto"].map(c => `${c}.ilike.%${termine}%`).join(","));
  }
  const { data, error } = await q.order("codice", { ascending: true }).limit(id ? 1 : 100);
  if (error) throw error;
  return ((data ?? []) as unknown as ImpiantoInstallatoReale[]).filter(i => i.company_id === ambito.aziendaId && (!id || i.id === id));
}

/** Solo rapportini realmente associati all'impianto, senza usare ID di altre famiglie di verbale. */
export async function verbaliImpiantoInstallato(ambito: AmbitoInstallatoReale, impiantoId: string, client: ClientLettura = supabase): Promise<VerbaleInstallatoReale[]> {
  if (!ambito.aziendaId || !impiantoId) return [];
  let q = client.from("rapportini_intervento")
    .select("id,company_id,impianto_id,ticket_id,numero,data_intervento,stato_chiusura,firmato_tecnico_at")
    .eq("company_id", ambito.aziendaId).eq("impianto_id", impiantoId);
  if (ambito.soloAssegnatiA) q = q.eq("tecnico_id", ambito.soloAssegnatiA);
  const { data, error } = await q.order("data_intervento", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []).filter(v => v.company_id === ambito.aziendaId && v.impianto_id === impiantoId);
}
export const nomeImpiantoInstallato = (i: ImpiantoInstallatoReale) => [i.codice, i.tipo_impianto, i.marca, i.modello, i.matricola ? `matr. ${i.matricola}` : null].filter(Boolean).join(" · ");
export const linkImpiantoInstallato = (id: string) => `/azienda/manutenzione/impianto/${encodeURIComponent(id)}`;
export const linkStoricoInstallato = (id: string) => `/azienda/impianti/${encodeURIComponent(id)}/storico`;
export function associaImpiantoInstallato(value: InterventoEdilizio["installato"], impianto: ImpiantoInstallatoReale, aziendaId: string): NonNullable<InterventoEdilizio["installato"]> {
  if (impianto.company_id !== aziendaId) throw new Error("L'impianto non appartiene all'azienda corrente.");
  const base = value ?? { elementoId: "", versioneModello: "", matricola: "", garanzia: "", verbale: "", asBuilt: "" };
  return { ...base, impiantoId: impianto.id, matricola: impianto.matricola ?? "", garanzia: impianto.garanzia_scadenza ?? "", verbaleId: undefined, verbale: "" };
}
