import { addDays, parseISO } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { piattaformaDelContatto } from "./crmAttribution";
import type { ContattoInserzione } from "./numeriInserzioni";

const COLONNE_CONTATTO =
  "id, created_at, first_name, last_name, email, phone, source, source_campaign_id, attr_source, attr_medium, attr_campaign, meta_campaign_id, meta_adset_id, meta_ad_id, google_campaign_id, google_ad_group_id, google_ad_id, gclid, wbraid, gbraid";

/** Intervallo locale semiaperto per includere anche le frazioni di secondo dell’ultimo giorno. */
export async function leggiContatti(companyId: string, dal: string, al: string): Promise<ContattoInserzione[]> {
  const righe = await leggiTutteLeRighe<ContattoInserzione>((da, a) => supabase
    .from("marketing_contacts").select(COLONNE_CONTATTO).eq("company_id", companyId).is("deleted_at", null)
    .gte("created_at", parseISO(dal).toISOString()).lt("created_at", addDays(parseISO(al), 1).toISOString())
    .order("created_at").order("id").range(da, a));
  const distinti = new Map(righe.map(r => [r.id, r]));
  return [...distinti.values()].filter(r => piattaformaDelContatto(r) || (r.attr_campaign && !r.attr_source && !r.source && !r.attr_medium));
}
