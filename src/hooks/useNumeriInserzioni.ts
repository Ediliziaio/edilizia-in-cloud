/** Spesa e contatti delle campagne nel periodo scelto e in quello prima. Le regole stanno in `lib/ads/numeriInserzioni`. */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { format, parseISO, startOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { isAdsAttributedContact, type MetaAttributedContactLike } from "@/lib/ads/crmAttribution";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import {
  calcolaNumeri, periodoPrecedente,
  type CampagnaDaContare, type ContattoInserzione, type Periodo, type RigaSpesa,
} from "@/lib/ads/numeriInserzioni";

const COLONNE_CONTATTO =
  "id, created_at, first_name, last_name, email, phone, source, source_campaign_id, attr_source, attr_medium, attr_campaign, meta_campaign_id, meta_adset_id, meta_ad_id, google_campaign_id, google_ad_group_id, google_ad_id, gclid, wbraid, gbraid";

async function leggiSpese(companyId: string, dal: string, al: string): Promise<RigaSpesa[]> {
  const [meta, google, aMano] = await Promise.all([
    leggiTutteLeRighe<{ campaign_id: string | null; date_start: string; spend_cents: number | null }>((da, a) => supabase
      .from("meta_insights_cache").select("campaign_id, date_start, spend_cents")
      // Solo le righe per campagna: nella stessa tabella ci sono anche i totali del conto.
      .eq("company_id", companyId).eq("level", "campaign").gte("date_start", dal).lte("date_start", al)
      .order("date_start").order("id").range(da, a)),
    leggiTutteLeRighe<{ campaign_id: string | null; campaign_name: string | null; date: string; spend: number | null }>((da, a) => supabase
      .from("google_ads_stats").select("campaign_id, campaign_name, date, spend")
      .eq("company_id", companyId).gte("date", dal).lte("date", al).order("date").order("id").range(da, a)),
    leggiTutteLeRighe<{ campaign_name: string | null; source: string | null; date: string; spend_amount: number | null }>((da, a) => supabase
      .from("campaign_costs").select("campaign_name, source, date, spend_amount")
      .eq("company_id", companyId).gte("date", dal).lte("date", al).order("date").order("id").range(da, a)),
  ]);
  return [
    ...meta.filter((r) => r.campaign_id).map((r) => ({ piattaforma: "meta" as const, campagna: r.campaign_id, nome: null as string | null, giorno: r.date_start, cent: Number(r.spend_cents ?? 0) })),
    ...google.map((r) => ({ piattaforma: "google" as const, campagna: r.campaign_id, nome: r.campaign_name, giorno: r.date, cent: Math.round(Number(r.spend ?? 0) * 100) })),
    // Volantini, fiere e simili stanno nella stessa tabella: qui contano solo i costi di Facebook e Google.
    ...aMano.filter((r) => !r.source || /google|adwords|meta|facebook|instagram|paid_social|ads/i.test(r.source))
      .map((r) => ({ piattaforma: /google|adwords/i.test(r.source ?? "") ? "google" as const : "meta" as const, campagna: null as string | null, nome: r.campaign_name, giorno: r.date, cent: Math.round(Number(r.spend_amount ?? 0) * 100) })),
  ];
}

async function leggiContatti(companyId: string, dal: string, al: string): Promise<ContattoInserzione[]> {
  const righe = await leggiTutteLeRighe<ContattoInserzione & MetaAttributedContactLike>((da, a) => supabase
    .from("marketing_contacts").select(COLONNE_CONTATTO).eq("company_id", companyId).is("deleted_at", null)
    .gte("created_at", parseISO(dal).toISOString()).lte("created_at", new Date(`${al}T23:59:59.999`).toISOString())
    .order("created_at").order("id").range(da, a));
  return righe.filter((r) => isAdsAttributedContact(r));
}

export function useNumeriInserzioni(companyId: string | undefined, campagne: readonly CampagnaDaContare[], da: Date, a: Date) {
  const periodo = useMemo<Periodo>(() => ({ da: format(da, "yyyy-MM-dd"), a: format(a, "yyyy-MM-dd") }), [da, a]);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const inizioMese = format(startOfMonth(new Date()), "yyyy-MM-dd");
  const prima = periodoPrecedente(periodo).da;
  // Il mese in corso serve sempre, per il limite di spesa.
  const dal = prima < inizioMese ? prima : inizioMese;
  const al = periodo.a > oggi ? periodo.a : oggi;
  const attivo = !!companyId && campagne.length > 0;

  const spese = useQuery({
    queryKey: ["numeri-inserzioni", "spese", companyId, dal, al], enabled: attivo, staleTime: 60_000,
    queryFn: () => leggiSpese(companyId!, dal, al),
  });
  const contatti = useQuery({
    queryKey: ["numeri-inserzioni", "contatti", companyId, dal, al], enabled: attivo, staleTime: 60_000,
    queryFn: () => leggiContatti(companyId!, dal, al),
  });

  const speseLette = spese.data ?? null, contattiLetti = contatti.data ?? null;
  const numeri = useMemo(() => calcolaNumeri({ campagne, spese: speseLette, contatti: contattiLetti, periodo }), [campagne, speseLette, contattiLetti, periodo]);
  const spesaDelMeseCent = useMemo(
    () => calcolaNumeri({ campagne, spese: speseLette, contatti: null, periodo: { da: inizioMese, a: oggi } }).totale.spesaCent,
    [campagne, speseLette, inizioMese, oggi],
  );
  return {
    ...numeri, spesaDelMeseCent, periodo, spese: speseLette, contattiLetti,
    inAttesa: attivo && (spese.isLoading || contatti.isLoading),
    speseNonLette: spese.isError, contattiNonLetti: contatti.isError,
    riprova: () => { void spese.refetch(); void contatti.refetch(); },
  };
}
