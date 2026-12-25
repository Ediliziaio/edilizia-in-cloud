import { supabase } from "@/integrations/supabase/client";
import { sovrapposizioni } from "./orari";

/**
 * Gli altri appuntamenti della persona che cadono nello stesso orario. Si chiede al database e non alla pagina,
 * perché un filtro acceso può nascondere proprio l'impegno che si accavalla.
 */
export async function impegniAccavallati({ companyId, persona, giorno, inizio, fine, escludi }: {
  companyId: string;
  persona: string | null | undefined;
  giorno: string;
  inizio: string | null | undefined;
  fine?: string | null;
  escludi?: string;
}) {
  if (!persona || !inizio) return [];
  let query = supabase
    .from("appointments")
    .select("id, title, appointment_time, appointment_end_time")
    .eq("company_id", companyId)
    .eq("appointment_date", giorno)
    .eq("assigned_to", persona)
    .neq("status", "annullato");
  if (escludi) query = query.neq("id", escludi);
  const { data, error } = await query.order("appointment_time", { ascending: true });
  if (error) throw error;
  return sovrapposizioni(inizio, fine ?? "", data ?? []);
}

/** «Sopralluogo Rossi (09:00–10:30), …» */
export const elencoImpegni = (impegni: { title: string; appointment_time: string | null; appointment_end_time?: string | null }[]) =>
  impegni.map((i) => `${i.title} (${[i.appointment_time, i.appointment_end_time].filter(Boolean).map((o) => o!.slice(0, 5)).join("–")})`).join(", ");
