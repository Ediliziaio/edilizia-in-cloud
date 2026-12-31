/** Spesa e contatti delle campagne nel periodo scelto e in quello prima. Le regole stanno in `lib/ads/numeriInserzioni`. */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { integraContoGoogle } from "@/lib/ads/spesaGoogle";
import type { SpesaGoogle } from "../../supabase/functions/_shared/googleAdsSpesa";
import { format, startOfMonth } from "date-fns";
import { supabase } from "@/integrations/supabase/client";
import { leggiContatti } from "@/lib/ads/contattiInserzioni";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import {
  calcolaNumeri, periodoPrecedente,
  type CampagnaDaContare, type Periodo, type RigaSpesa,
} from "@/lib/ads/numeriInserzioni";

async function leggiSpese(companyId: string, dal: string, al: string, usaArchivioGoogle: boolean): Promise<RigaSpesa[]> {
  const [meta, google, aMano] = await Promise.all([
    leggiTutteLeRighe<{ campaign_id: string | null; date_start: string; spend_cents: number | null }>((da, a) => supabase
      .from("meta_insights_cache").select("campaign_id, date_start, spend_cents")
      // Solo le righe per campagna: nella stessa tabella ci sono anche i totali del conto.
      .eq("company_id", companyId).eq("level", "campaign").gte("date_start", dal).lte("date_start", al)
      .order("date_start").order("id").range(da, a)),
    usaArchivioGoogle ? leggiTutteLeRighe<{ campaign_id: string | null; campaign_name: string | null; date: string; spend: number | null }>((da, a) => supabase
      .from("google_ads_stats").select("campaign_id, campaign_name, date, spend")
      .eq("company_id", companyId).gte("date", dal).lte("date", al).order("date").order("id").range(da, a)) : [],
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

interface CollegamentoGoogle {
  cliente: string | null;
  inAttesa: boolean;
  errore: boolean;
  riprova: () => void;
}

export function useNumeriInserzioni(companyId: string | undefined, locali: readonly CampagnaDaContare[], da: Date, a: Date, conto: CollegamentoGoogle) {
  const periodo = useMemo<Periodo>(() => ({ da: format(da, "yyyy-MM-dd"), a: format(a, "yyyy-MM-dd") }), [da, a]);
  const oggi = format(new Date(), "yyyy-MM-dd");
  const inizioMese = format(startOfMonth(new Date()), "yyyy-MM-dd");
  const prima = periodoPrecedente(periodo).da;
  // Il mese in corso serve sempre, per il limite di spesa.
  const dal = prima < inizioMese ? prima : inizioMese;
  const al = periodo.a > oggi ? periodo.a : oggi;
  const attivo = !!companyId && (locali.length > 0 || !!conto.cliente);
  const archivio = !conto.cliente && !conto.errore && !conto.inAttesa;
  const google = useQuery({
    queryKey: ["numeri-inserzioni", "google", companyId, conto.cliente, dal, al],
    enabled: attivo && !!conto.cliente && !conto.errore,
    staleTime: 5 * 60_000, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke<SpesaGoogle>("google-ads-sync-campaigns", {
        body: { action: "spesa", company_id: companyId, date_start: dal, date_end: al },
      });
      if (error) throw error;
      if (!data || data.cliente !== conto.cliente || data.da !== dal || data.a !== al
        || !Array.isArray(data.campagne) || !Array.isArray(data.giorni)) throw new Error("Risposta Google Ads non valida");
      return data;
    },
  });
  const valutaNonEuro = google.data?.valuta && google.data.valuta !== "EUR" ? google.data.valuta : null;
  const erroreGoogle = conto.errore || google.isError || !!valutaNonEuro;
  const diretta = useMemo(() => google.data && !erroreGoogle
    ? integraContoGoogle(locali, google.data) : null, [locali, google.data, erroreGoogle]);
  const campagne = diretta?.campagne ?? locali;

  const spese = useQuery({
    queryKey: ["numeri-inserzioni", "spese", companyId, dal, al, archivio], enabled: attivo && !conto.inAttesa, staleTime: 60_000,
    queryFn: () => leggiSpese(companyId!, dal, al, archivio),
  });
  const contatti = useQuery({
    queryKey: ["numeri-inserzioni", "contatti", companyId, dal, al], enabled: attivo, staleTime: 60_000,
    queryFn: () => leggiContatti(companyId!, dal, al),
  });

  const speseLette = useMemo(() => {
    if (!spese.data || spese.isError) return null;
    if (archivio) return spese.data;
    return [...spese.data.filter(r => r.piattaforma !== "google"), ...(diretta?.righe ?? [])];
  }, [spese.data, spese.isError, archivio, diretta]);
  const contattiLetti = contatti.isError ? null : contatti.data ?? null;
  const numeri = useMemo(() => calcolaNumeri({ campagne, spese: speseLette, contatti: contattiLetti, periodo }), [campagne, speseLette, contattiLetti, periodo]);
  const spesaDelMeseCent = useMemo(
    () => calcolaNumeri({ campagne, spese: speseLette, contatti: null, periodo: { da: inizioMese, a: oggi } }).totale.spesaCent,
    [campagne, speseLette, inizioMese, oggi],
  );
  const riepilogoGoogle = useMemo(() => {
    if (!diretta || !google.data) return null;
    const micros = google.data.giorni.reduce((somma, r) =>
      r.giorno >= periodo.da && r.giorno <= periodo.a ? somma + r.micros : somma, 0);
    const spesaCent = Math.round(micros / 10_000);
    const contatti = contattiLetti ? campagne.reduce((somma, c) => c.piattaforma === "google"
      ? somma + (numeri.perCampagna.get(c.id)?.contatti ?? 0) : somma, numeri.googleSenzaCampagna) : null;
    return { spesaCent, contatti, costoCent: contatti ? Math.round(micros / (10_000 * contatti)) : null };
  }, [campagne, contattiLetti, diretta, google.data, numeri.perCampagna, numeri.googleSenzaCampagna, periodo]);
  const mancaGoogle = erroreGoogle || conto.inAttesa || google.isLoading;
  const totale = mancaGoogle ? { ...numeri.totale, spesaCent: null, costoCent: null, spesaPrimaCent: null, costoPrimaCent: null } : numeri.totale;
  return {
    ...numeri, totale, campagne, spesaDelMeseCent: mancaGoogle ? null : spesaDelMeseCent,
    periodo, spese: speseLette, contattiLetti,
    riepilogoGoogle, clienteGoogle: conto.cliente, valutaNonEuro, erroreGoogle, aggiornamentoGoogle: google.isFetching,
    inAttesa: conto.inAttesa || (attivo && (spese.isLoading || contatti.isLoading || google.isLoading)),
    speseNonLette: spese.isError || erroreGoogle, contattiNonLetti: contatti.isError,
    riprova: () => {
      if (conto.errore) conto.riprova();
      else if (conto.cliente) void google.refetch();
      if (attivo) { void spese.refetch(); void contatti.refetch(); }
    },
  };
}
